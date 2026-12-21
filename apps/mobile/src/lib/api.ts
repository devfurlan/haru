// Cliente da API mobile (/api/mobile/v1/*). Anexa o Bearer token da sessão Supabase
// em cada request. Os tipos espelham o JSON dos route handlers (datas viram string ISO).
import type { AvailableSlot, SeriesPreview } from '@haru/shared';
import * as Sentry from '@sentry/react-native';

import { supabase } from './supabase';

const BASE = process.env.EXPO_PUBLIC_API_URL;
if (!BASE) throw new Error('Falta EXPO_PUBLIC_API_URL no .env');
// Em dev, imprime no terminal do Metro qual API o bundle está usando - pega na hora
// bundle velho apontando pra túnel morto / localhost.
if (__DEV__) console.log('[api] BASE =', BASE);

export type Me = {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  pendingPhone: string | null;
  phoneVerified: boolean;
  avatarUrl: string | null;
  document: string | null;
  birthDate: string | null;
  appointmentEmailsEnabled: boolean;
  reviewInvitesEnabled: boolean;
  returnRemindersEnabled: boolean;
};

export type SupportTurn = { role: 'USER' | 'ASSISTANT'; body: string; createdAt: string };

export type PaymentLite = { status: string; amountCents: number } | null;

// Espelha CustomerAppointmentItem do web, com startsAt serializado como string ISO.
export type AppointmentItem = {
  id: string;
  serviceId: string;
  serviceName: string;
  serviceActive: boolean;
  durationMinutes: number;
  priceCents: number;
  professionalName: string | null;
  startsAt: string;
  whenLabel: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELED' | 'COMPLETED' | 'NO_SHOW';
  seriesId: string | null;
  tenant: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
    logoUrl: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  openWeekdays: number[];
  currentDateStr: string;
  isPast: boolean;
  /** Já realizado (terminou, não cancelado/falta) - libera "Avaliar". Gate canônico do motor
   *  (endsAt), computado no servidor; NÃO recalcular no app com startsAt. */
  isReviewable: boolean;
  isActive: boolean;
  payment: PaymentLite;
};

export type AppointmentsData = {
  upcoming: AppointmentItem[];
  past: AppointmentItem[];
  /** { [tenantId]: nota } - notas do cliente por estabelecimento (chip "sua nota"). */
  reviews: Record<string, number>;
};

export type MyReview = { rating: number | null; comment: string | null; canReview: boolean };

// Estabelecimento no diretório de busca (GET /tenants/search).
export type DiscoverTenant = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  address: string | null;
  // Distância em km até o usuário - só quando a busca envia lat/lng e o estabelecimento
  // tem coords cadastradas; null pra quem bate o nome mas não tem GPS.
  distanceKm?: number | null;
};

// Favorito do cliente (GET /favorites). Mesmos campos, com o id do tenant explícito.
export type FavoriteTenant = {
  tenantId: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  address: string | null;
};

export type PublicService = {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  priceCents: number;
  professionalIds: string[];
};

// Plano do Clube (assinatura de serviços) na vitrine do estabelecimento. Vazio = sem clube.
export type MembershipPlanPublic = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  creditsPerCycle: number;
  creditRollover: boolean;
  rolloverCap: number | null;
  serviceIds: string[];
};

export type PublicTenant = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  logoUrl: string | null;
  publicBookingEnabled: boolean;
  waitlistEnabled: boolean;
  horizonDays: number;
  openWeekdays: number[];
  services: PublicService[];
  professionals: { id: string; name: string | null; avatarUrl: string | null }[];
  membershipPlans: MembershipPlanPublic[];
};

export type RecurrenceFrequency = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

export type BookingResult =
  | {
      ok: true;
      status: string;
      summary: string;
      appointmentId: string;
      paymentAvailable: boolean;
      /** Agendamento coberto por crédito do Clube (não cobra). */
      coveredBySubscription: boolean;
      /** Assinatura que cobriu (plano + saldo restante), pra tela de sucesso. */
      membership: { planName: string; remainingCredits: number } | null;
    }
  | {
      ok: true;
      series: true;
      status: string;
      /** Resumo da 1ª ocorrência (serviço · dia/hora). */
      summary: string;
      createdCount: number;
      /** ISOs (UTC) das ocorrências puladas por conflito/expediente. */
      skipped: string[];
      beyondHorizon: number;
    };

export type PaymentResult =
  | {
      ok: true;
      method: string;
      checkoutUrl: string | null;
      pixQrCode: string | null;
      pixCopyPaste: string | null;
    }
  | { error: string; needsDocument?: boolean };

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// --- Fidelidade (cartões de carimbo). Espelha lib/loyalty-customer.ts do web. ---
export type LoyaltyCard = {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  logoUrl: string | null;
  stamps: number;
  required: number;
  /** 0-100. */
  pct: number;
  won: boolean;
  /** "A cada 10 visitas, corte de graça". */
  ruleLabel: string;
  /** "corte de graça" / "30% de desconto". */
  prizeLabel: string;
};

export type LoyaltyVisit = { id: string; serviceName: string; whenLabel: string };

export type LoyaltyCardDetail = LoyaltyCard & { timezone: string; visits: LoyaltyVisit[] };

// --- Clube (assinatura de serviços). Espelha lib/memberships/customer.ts do web. ---
// IMPORTANTE: crédito de assinatura (tickets que você GASTA) é coisa distinta do carimbo
// de fidelidade (que ENCHE). Linguagem visual própria - ver components/credit-ticket.tsx.
export type CustomerMembership = {
  membershipId: string;
  planId: string;
  tenantSlug: string;
  tenantName: string;
  logoUrl: string | null;
  planName: string;
  serviceLabel: string;
  coveredServiceIds: string[];
  status: 'PENDING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED';
  /** Status dá acesso a crédito (ativo, ou cancelado dentro do período pago). */
  creditsUsable: boolean;
  creditBalance: number;
  creditsPerCycle: number;
  creditsLabel: string;
  rollover: boolean;
  ruleShort: string;
  ruleLong: string;
  priceCents: number;
  priceLabel: string;
  renewsLabel: string | null;
  nextChargeLabel: string | null;
  periodEndLabel: string | null;
  cardLabel: string | null;
  creditsExpireLabel: string | null;
  canCancel: boolean;
  payFailed: boolean;
  canceled: boolean;
};

export type MembershipChargeRow = {
  dateLabel: string;
  amountLabel: string;
  statusLabel: string;
  paid: boolean;
};

export type CustomerMembershipDetail = CustomerMembership & { history: MembershipChargeRow[] };

// Checkout da assinatura. Mesma forma do PaymentResult (checkout hospedado / Pix), + o id.
export type SubscribeResult =
  | { error: string; needsDocument?: boolean }
  | {
      ok: true;
      membershipId: string;
      checkoutUrl: string | null;
      pixQrCode: string | null;
      pixCopyPaste: string | null;
    };

// --- Fila de espera. Espelha os tipos da engine (apps/web/src/lib/waitlist.ts). ---
// Uma fila em que a conta está (GET /waitlist). offer presente = vaga aberta esperando.
export type CustomerWaitlistEntry = {
  entryId: string;
  tenantName: string;
  tenantSlug: string;
  logoUrl: string | null;
  serviceName: string;
  professionalId: string;
  professionalName: string | null;
  dateStr: string;
  dayLabel: string;
  position: number;
  offer: { offerId: string; slotsCount: number } | null;
};

// Tela de confirmação da vaga (GET /waitlist/[offerId]?entry=). `expired` = oferta
// encerrada/timer vencido (o cliente segue na fila). slots = TODOS os livres do dia.
export type WaitlistOfferView = {
  offerId: string;
  entryId: string;
  expired: boolean;
  dayLabel: string;
  professionalId: string;
  dateStr: string;
  professionalName: string | null;
  serviceName: string;
  tenantName: string;
  slug: string;
  slots: { startsAtIso: string; label: string }[];
  holdExpiresAtIso: string;
  confirmWindowSeconds: number;
  priceLabel: string | null;
};

export type WaitlistJoinResult = { ok: true; entryId: string; position: number };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(`${BASE}/api/mobile/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });
  const raw = await res.text();
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : `Erro ${res.status} do servidor.`;
    const err = new ApiError(res.status, message);
    // Só 5xx: as telas tratam o ApiError e mostram na UI, então o Sentry nunca veria
    // um backend quebrado. 4xx é esperado (validação, sessão expirada) e viraria ruído.
    // A URL/status já vêm no breadcrumb de fetch - não precisa de tag.
    if (res.status >= 500) Sentry.captureException(err);
    throw err;
  }
  // 2xx sem JSON = o servidor da API não está servindo /api/mobile (dev server
  // desatualizado, HTML de 404, etc.). Vira erro claro em vez de quebrar a tela.
  if (body === null) {
    throw new ApiError(
      res.status,
      'O servidor da API não retornou JSON. Ele está no ar e atualizado?',
    );
  }
  return body as T;
}

export const api = {
  me: () => request<Me>('/me'),
  // Atualiza cadastro (nome/CPF/nascimento) e/ou a preferência de e-mails. Envia só os
  // campos presentes; o servidor aplica cada bloco de forma independente.
  updateMe: (input: {
    name?: string;
    document?: string;
    birthDate?: string;
    appointmentEmailsEnabled?: boolean;
    reviewInvitesEnabled?: boolean;
    returnRemindersEnabled?: boolean;
  }) => request<{ ok: true }>('/me', { method: 'PATCH', body: JSON.stringify(input) }),
  deleteAccount: () => request<{ ok: true }>('/me', { method: 'DELETE' }),
  // Troca/confirma telefone via OTP por SMS (Twilio Verify), em 2 passos.
  sendPhoneCode: (phone: string) =>
    request<{ ok: true }>('/me/phone/send-code', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),
  changePhone: (phone: string, code: string) =>
    request<{ ok: true }>('/me/phone', { method: 'POST', body: JSON.stringify({ phone, code }) }),
  // Salva o WhatsApp como PENDENTE (sem SMS) no onboarding de quem entrou com Google e
  // ainda não tem número - a partir daí o agendamento pré-preenche e não pede "Seus dados".
  setPendingPhone: (phone: string) =>
    request<{ ok: true }>('/me/phone/pending', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),
  // Foto de perfil: a imagem já vem reduzida (128px jpeg) em base64. Trocar apaga a antiga.
  uploadAvatar: (dataBase64: string) =>
    request<{ ok: true; avatarUrl: string }>('/me/avatar', {
      method: 'POST',
      body: JSON.stringify({ dataBase64 }),
    }),
  removeAvatar: () => request<{ ok: true }>('/me/avatar', { method: 'DELETE' }),
  appointments: () => request<AppointmentsData>('/appointments'),
  cancel: (id: string) => request<{ ok: true }>(`/appointments/${id}/cancel`, { method: 'POST' }),
  reschedule: (id: string, newStartsAtIso: string) =>
    request<{ ok: true }>(`/appointments/${id}/reschedule`, {
      method: 'POST',
      body: JSON.stringify({ newStartsAtIso }),
    }),
  rescheduleSlots: (id: string, serviceId: string, dateStr: string) =>
    request<{ slots: AvailableSlot[] }>(`/appointments/${id}/reschedule-slots`, {
      method: 'POST',
      body: JSON.stringify({ serviceId, dateStr }),
    }),
  rebook: (sourceAppointmentId: string, slotIso: string) =>
    request<{ ok: true; status: string }>('/rebook', {
      method: 'POST',
      body: JSON.stringify({ sourceAppointmentId, slotIso }),
    }),
  rebookSlots: (sourceAppointmentId: string, serviceId: string, dateStr: string) =>
    request<{ slots: AvailableSlot[] }>('/rebook-slots', {
      method: 'POST',
      body: JSON.stringify({ sourceAppointmentId, serviceId, dateStr }),
    }),

  // --- Público (agendar do zero num negócio) + cadastro ---
  signup: (input: {
    email: string;
    password: string;
    name: string;
    phone: string;
    acceptTerms: boolean;
  }) => request<{ ok: true }>('/auth/signup', { method: 'POST', body: JSON.stringify(input) }),
  // Pós-login com Google: garante o CustomerAccount (a sessão já existe). 409 = e-mail
  // já usado por conta de senha.
  oauthEnsure: (appleAuthorizationCode?: string | null) =>
    request<{ ok: true }>('/auth/oauth', {
      method: 'POST',
      ...(appleAuthorizationCode ? { body: JSON.stringify({ appleAuthorizationCode }) } : {}),
    }),
  tenant: (slug: string) => request<PublicTenant>(`/tenants/${slug}`),
  // Diretório: com lat/lng ordena por proximidade; com q filtra por nome. Combináveis.
  searchTenants: (params: { q?: string; lat?: number; lng?: number }) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.lat != null && params.lng != null) {
      sp.set('lat', String(params.lat));
      sp.set('lng', String(params.lng));
    }
    return request<{ results: DiscoverTenant[] }>(`/tenants/search?${sp.toString()}`);
  },

  // --- Favoritos (cross-tenant, por CustomerAccount) ---
  favorites: () => request<{ favorites: FavoriteTenant[] }>('/favorites'),
  addFavorite: (tenantId: string) =>
    request<{ ok: true }>('/favorites', { method: 'POST', body: JSON.stringify({ tenantId }) }),
  removeFavorite: (tenantId: string) =>
    request<{ ok: true }>(`/favorites/${tenantId}`, { method: 'DELETE' }),

  // --- Fidelidade ---
  loyalty: () => request<{ cards: LoyaltyCard[] }>('/loyalty'),
  loyaltyDetail: (tenantId: string) => request<LoyaltyCardDetail>(`/loyalty/${tenantId}`),
  loyaltyRedeem: (tenantId: string) =>
    request<{ ok: true; prizeLabel: string; required: number }>(`/loyalty/${tenantId}/redeem`, {
      method: 'POST',
    }),

  // --- Clube (assinatura de serviços) ---
  // Assina um plano. Retorna o checkout hospedado (cartão) ou o Pix; a ativação e os
  // créditos são webhook-driven. needsDocument = pede o CPF do pagador (o gateway exige).
  subscribe: (
    slug: string,
    input: { planId: string; method: 'PIX' | 'CREDIT_CARD'; document?: string },
  ) =>
    request<SubscribeResult>(`/tenants/${slug}/subscribe`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  // "Meus créditos": as assinaturas da conta (vários estabelecimentos).
  myMemberships: () => request<{ memberships: CustomerMembership[] }>('/memberships'),
  // Uma assinatura + histórico de cobranças (tela "Gerenciar").
  membershipDetail: (membershipId: string) =>
    request<CustomerMembershipDetail>(`/memberships/${membershipId}`),
  // Cancela (self-service). Créditos valem até o fim do período pago.
  cancelMembership: (membershipId: string) =>
    request<{ ok: true }>(`/memberships/${membershipId}/cancel`, { method: 'POST' }),

  // --- Fila de espera (dia lotado -> "me avisa se abrir") ---
  // Entra na fila do dia + profissional. Retorna a posição pra tela de sucesso.
  joinWaitlist: (
    slug: string,
    input: {
      serviceId: string;
      professionalId: string;
      dateStr: string;
      name: string;
      phone?: string;
    },
  ) =>
    request<WaitlistJoinResult>(`/tenants/${slug}/waitlist`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  // "Meus interesses": as filas da conta (dias/estabelecimentos diferentes).
  waitlistEntries: () => request<{ entries: CustomerWaitlistEntry[] }>('/waitlist'),
  leaveWaitlist: (input: { slug: string; professionalId: string; dateStr: string }) =>
    request<{ ok: true }>('/waitlist/leave', { method: 'POST', body: JSON.stringify(input) }),
  // Vaga aberta (deep link do push): todos os horários livres do dia + timer.
  waitlistOffer: (offerId: string, entryId: string) =>
    request<WaitlistOfferView>(`/waitlist/${offerId}?entry=${encodeURIComponent(entryId)}`),
  // Confirma o horário escolhido. 2xx = garantiu; erro (400) = corrida/expirou -> a tela
  // re-lê a oferta pra decidir entre re-escolher, "alguém pegou antes" ou "tempo esgotou".
  confirmWaitlistSlot: (offerId: string, input: { entryId: string; slotIso: string }) =>
    request<{ ok: true; appointmentId: string }>(`/waitlist/${offerId}/confirm`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  tenantSlots: (slug: string, serviceId: string, dateStr: string, professionalId?: string) =>
    request<{ slots: AvailableSlot[] }>(`/tenants/${slug}/slots`, {
      method: 'POST',
      body: JSON.stringify({ serviceId, dateStr, professionalId }),
    }),
  // Horários de um dia pra trocar o dia de uma ocorrência da série (janela de 90 dias,
  // profissional fixo). Separado de tenantSlots, que corta no horizonte de avulso (60d).
  seriesDaySlots: (slug: string, serviceId: string, professionalId: string, dateStr: string) =>
    request<{ slots: AvailableSlot[] }>(`/tenants/${slug}/bookings/series-slots`, {
      method: 'POST',
      body: JSON.stringify({ serviceId, professionalId, dateStr }),
    }),
  // Prévia editável da recorrência: ocorrências (mesmo dia/horário) com status + horários
  // livres do dia, pro app deixar trocar/remover antes de confirmar.
  previewSeries: (
    slug: string,
    input: {
      serviceId: string;
      professionalId?: string;
      slotIso: string;
      frequency: RecurrenceFrequency;
      occurrences: number;
    },
  ) =>
    request<SeriesPreview>(`/tenants/${slug}/bookings/preview`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  createBooking: (
    slug: string,
    input: {
      serviceId: string;
      professionalId?: string;
      slotIso: string;
      name: string;
      phone: string;
      /** Recorrência opcional. Ausente/omitido = agendamento avulso. */
      frequency?: RecurrenceFrequency;
      /** Ocorrências escolhidas na prévia editável (ISO UTC, inclui a 1ª). */
      slotIsos?: string[];
    },
  ) =>
    request<BookingResult>(`/tenants/${slug}/bookings`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // --- Pagamento (reusa o gateway do web; 200 sempre, inspecionar o retorno) ---
  pay: (slug: string, appointmentId: string, method: 'PIX' | 'CREDIT_CARD', document?: string) =>
    request<PaymentResult>(`/tenants/${slug}/pay`, {
      method: 'POST',
      body: JSON.stringify({ appointmentId, method, document }),
    }),

  // --- Suporte (bot de IA in-app) ---
  getSupport: () => request<{ history: SupportTurn[] }>('/support'),
  sendSupport: (text: string) =>
    request<{ reply: string }>('/support', { method: 'POST', body: JSON.stringify({ text }) }),

  // --- Avaliações ---
  myReview: (tenantId: string) =>
    request<MyReview>(`/reviews?tenantId=${encodeURIComponent(tenantId)}`),
  submitReview: (tenantId: string, rating: number, comment: string) =>
    request<{ ok: true }>('/reviews', {
      method: 'POST',
      body: JSON.stringify({ tenantId, rating, comment }),
    }),
  requestOwnerContact: (tenantId: string) =>
    request<{ ok: true }>('/reviews/contact', {
      method: 'POST',
      body: JSON.stringify({ tenantId }),
    }),

  // --- Push ---
  pushRegister: (expoPushToken: string, platform: string) =>
    request<{ ok: true }>('/push/register', {
      method: 'POST',
      body: JSON.stringify({ expoPushToken, platform }),
    }),
  pushUnregister: (expoPushToken: string) =>
    request<{ ok: true }>('/push/unregister', {
      method: 'POST',
      body: JSON.stringify({ expoPushToken }),
    }),
};
