'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { useFormStatus } from 'react-dom';

import { SlotPicker } from '@/components/slot-picker';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RECURRENCE_OCCURRENCE_OPTIONS, type RecurrenceFrequency } from '@/lib/recurrence';
import { formatPhoneBR, maskPhoneBRInput } from '@haru/shared';

const SELECT_CLS =
  'flex h-11 w-full rounded-xl border border-edge bg-cream px-3.5 text-sm text-ink outline-none focus:border-green-deep';

import {
  createManualAppointment,
  getTenantAvailableSlots,
  searchClients,
  type ClientSearchHit,
  type CreateAppointmentResult,
} from '../actions';

type FrequencyChoice = 'NONE' | RecurrenceFrequency;

const FREQUENCY_LABELS: Record<FrequencyChoice, string> = {
  NONE: 'Não repetir',
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quinzenal',
  MONTHLY: 'Mensal',
};

const FREQUENCY_ORDER: FrequencyChoice[] = ['NONE', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'];

interface ServiceOption {
  id: string;
  name: string;
  durationMinutes: number;
  priceCents: number;
  /** Profissionais que atendem este serviço. */
  professionalIds: string[];
}

interface ProfessionalOption {
  id: string;
  name: string | null;
}

interface NewAppointmentFormProps {
  services: ServiceOption[];
  professionals: ProfessionalOption[];
  timezone: string;
  openWeekdays: number[];
  horizonDays: number;
}

function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h${m}min`;
}

/**
 * Escolhe o cliente: busca no cadastro do estabelecimento (inclui quem se cadastrou no app
 * e já é cliente daqui) ou cai pro cadastro rápido (telefone + nome) de cliente novo.
 * Emite `contactId` (escolhido) OU `contactPhone`/`contactName` (novo).
 */
function ClientPicker() {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ClientSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<ClientSearchHit | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');

  useEffect(() => {
    const q = query.trim();
    if (picked || isNew || q.length < 2) {
      setHits([]);
      return;
    }
    let stale = false;
    setSearching(true);
    const t = setTimeout(() => {
      searchClients(q)
        .then((r) => !stale && setHits(r))
        .finally(() => !stale && setSearching(false));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, picked, isNew]);

  function startNew() {
    // Aproveita o que já foi digitado: dígitos viram telefone, texto vira nome.
    const q = query.trim();
    if (/\d{4,}/.test(q)) setNewPhone(maskPhoneBRInput(q));
    else if (q) setNewName(q);
    setIsNew(true);
  }

  if (picked) {
    const detail = formatPhoneBR(picked.phone) || picked.email;
    return (
      <div className="space-y-2">
        <Label>Cliente</Label>
        <div className="border-edge bg-cream flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5">
          <div className="min-w-0 text-sm">
            <p className="text-ink truncate font-medium">
              {picked.name ?? 'Sem nome'}
              {picked.hasAccount && (
                <span className="bg-chip text-green-emph ml-2 rounded-full px-2 py-0.5 text-xs font-normal">
                  App
                </span>
              )}
            </p>
            {detail && <p className="text-ink-70 truncate text-xs">{detail}</p>}
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(null)}>
            Trocar
          </Button>
        </div>
        <input type="hidden" name="contactId" value={picked.id} />
      </div>
    );
  }

  if (isNew) {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Cliente novo</Label>
          <button
            type="button"
            className="text-ink-70 text-xs underline underline-offset-4"
            onClick={() => setIsNew(false)}
          >
            Buscar cliente cadastrado
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="contactPhone">Telefone do cliente</Label>
            <Input
              id="contactPhone"
              name="contactPhone"
              type="tel"
              inputMode="numeric"
              placeholder="(11) 98765-4321"
              required
              value={newPhone}
              onChange={(e) => setNewPhone(maskPhoneBRInput(e.target.value))}
            />
            <p className="text-muted-foreground text-xs">Com DDD.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="contactName">Nome (opcional)</Label>
            <Input
              id="contactName"
              name="contactName"
              placeholder="Maria Silva"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
        </div>
      </div>
    );
  }

  const q = query.trim();
  return (
    <div className="space-y-2">
      <Label htmlFor="clientSearch">Cliente</Label>
      <Input
        id="clientSearch"
        placeholder="Buscar por nome, telefone ou e-mail"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {q.length >= 2 && (
        <div className="border-edge bg-cream overflow-hidden rounded-xl border">
          {hits.map((c) => {
            const detail = formatPhoneBR(c.phone) || c.email;
            return (
              <button
                key={c.id}
                type="button"
                className="border-edge hover:bg-chip flex w-full items-center justify-between gap-3 border-b px-3.5 py-2.5 text-left text-sm last:border-b-0"
                onClick={() => setPicked(c)}
              >
                <span className="min-w-0">
                  <span className="text-ink block truncate font-medium">
                    {c.name ?? 'Sem nome'}
                  </span>
                  {detail && <span className="text-ink-70 block truncate text-xs">{detail}</span>}
                </span>
                {c.hasAccount && (
                  <span className="bg-chip text-green-emph shrink-0 rounded-full px-2 py-0.5 text-xs">
                    App
                  </span>
                )}
              </button>
            );
          })}
          {!searching && hits.length === 0 && (
            <p className="text-ink-70 px-3.5 py-2.5 text-sm">Nenhum cliente encontrado.</p>
          )}
          <button
            type="button"
            className="text-green-emph hover:bg-chip w-full px-3.5 py-2.5 text-left text-sm font-medium"
            onClick={startNew}
          >
            + Cadastrar cliente novo
          </button>
        </div>
      )}
      {q.length < 2 && (
        <button
          type="button"
          className="text-ink-70 text-xs underline underline-offset-4"
          onClick={startNew}
        >
          Ou cadastrar cliente novo
        </button>
      )}
    </div>
  );
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="coral" className="w-full" disabled={pending || disabled}>
      {pending ? 'Criando…' : 'Confirmar agendamento'}
    </Button>
  );
}

export function NewAppointmentForm({
  services,
  professionals,
  timezone,
  openWeekdays,
  horizonDays,
}: NewAppointmentFormProps) {
  const [state, formAction] = useActionState<CreateAppointmentResult, FormData>(
    createManualAppointment,
    undefined,
  );

  const [serviceId, setServiceId] = useState('');
  // '' = sem preferência (o sistema atribui um profissional livre).
  const [professionalId, setProfessionalId] = useState('');
  // Slot escolhido na grade (ISO UTC) - o servidor revalida que é um horário livre.
  const [startsAtIso, setStartsAtIso] = useState('');
  const [frequency, setFrequency] = useState<FrequencyChoice>('NONE');
  const [occurrences, setOccurrences] = useState(4);

  // Encaixe: libera as 24h e a sobreposição. Troca a grade de slots por
  // data+hora livres e força agendamento avulso (sem recorrência).
  const [encaixe, setEncaixe] = useState(false);
  const [encaixeDate, setEncaixeDate] = useState('');
  const [encaixeTime, setEncaixeTime] = useState('');

  // Profissionais que atendem o serviço escolhido. O seletor só aparece quando há
  // mais de um (caso solo / serviço com 1 profissional = sem passo extra).
  const selectedService = services.find((s) => s.id === serviceId);
  const serviceProfs = selectedService
    ? professionals.filter((p) => selectedService.professionalIds.includes(p.id))
    : [];
  const showProfPicker = serviceProfs.length > 1;

  // Sucesso de uma série criada: mostra resumo em vez de redirecionar.
  if (state && 'ok' in state) {
    const skippedFmt = state.skipped.map((iso) =>
      new Intl.DateTimeFormat('pt-BR', {
        timeZone: timezone,
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso)),
    );
    return (
      <div className="space-y-4">
        <div className="border-green-bright/40 bg-chip text-ink rounded-2xl border p-4 text-sm">
          <p className="text-green-emph font-semibold">
            Série criada: {state.createdCount}{' '}
            {state.createdCount === 1 ? 'agendamento' : 'agendamentos'}.
          </p>
          {skippedFmt.length > 0 && (
            <div className="text-ink-70 mt-2">
              <p>Pulamos {skippedFmt.length} por horário ocupado ou fora do expediente:</p>
              <ul className="mt-1 list-inside list-disc">
                {skippedFmt.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}
          {state.beyondHorizon > 0 && (
            <p className="text-ink-70 mt-2">
              {state.beyondHorizon}{' '}
              {state.beyondHorizon === 1 ? 'ocorrência ficou' : 'ocorrências ficaram'} além do
              limite de 90 dias e não {state.beyondHorizon === 1 ? 'foi' : 'foram'} criada
              {state.beyondHorizon === 1 ? '' : 's'}.
            </p>
          )}
        </div>
        <Button asChild variant="coral">
          <Link href="/appointments">Ver agenda</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      <ClientPicker />

      <div className="space-y-2">
        <Label htmlFor="serviceId">Serviço</Label>
        <select
          id="serviceId"
          name="serviceId"
          required
          className={SELECT_CLS}
          value={serviceId}
          onChange={(e) => {
            setServiceId(e.target.value);
            // Troca de serviço pode mudar quem atende: volta pra "sem preferência".
            setProfessionalId('');
          }}
        >
          <option value="" disabled>
            Selecione um serviço
          </option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {formatDuration(s.durationMinutes)} · {formatBRL(s.priceCents)}
            </option>
          ))}
        </select>
      </div>

      {showProfPicker && (
        <div className="space-y-2">
          <Label htmlFor="professionalId">Profissional</Label>
          <select
            id="professionalId"
            name="professionalId"
            className={SELECT_CLS}
            value={professionalId}
            onChange={(e) => setProfessionalId(e.target.value)}
          >
            <option value="">Sem preferência</option>
            {serviceProfs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name ?? 'Sem nome'}
              </option>
            ))}
          </select>
        </div>
      )}

      <label className="bg-muted/40 flex items-start gap-3 rounded-lg border p-3">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={encaixe}
          onChange={(e) => setEncaixe(e.target.checked)}
        />
        <span className="space-y-0.5 text-sm">
          <span className="block font-medium">Encaixe</span>
          <span className="text-muted-foreground block text-xs">
            Libera qualquer horário das 24h e permite sobrepor outro agendamento. Ignora o
            expediente. Sempre avulso (sem repetição).
          </span>
        </span>
        <input type="hidden" name="encaixe" value={encaixe ? 'on' : ''} />
      </label>

      <div className="space-y-2">
        <Label>Data e hora</Label>
        {encaixe ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="encaixeDate">Data</Label>
              <Input
                id="encaixeDate"
                name="encaixeDate"
                type="date"
                value={encaixeDate}
                onChange={(e) => setEncaixeDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="encaixeTime">Hora</Label>
              <Input
                id="encaixeTime"
                name="encaixeTime"
                type="time"
                value={encaixeTime}
                onChange={(e) => setEncaixeTime(e.target.value)}
              />
            </div>
            <p className="text-muted-foreground col-span-full text-xs">
              Interpretado no seu fuso ({timezone}). Sem validação de disponibilidade.
            </p>
          </div>
        ) : serviceId ? (
          <SlotPicker
            serviceId={serviceId}
            timezone={timezone}
            openWeekdays={openWeekdays}
            horizonDays={horizonDays}
            value={startsAtIso}
            onChange={setStartsAtIso}
            professionalId={professionalId}
            loadSlots={(sid, d) =>
              getTenantAvailableSlots(sid, d, undefined, professionalId || undefined)
            }
          />
        ) : (
          <p className="bg-muted text-muted-foreground rounded-lg border p-4 text-sm">
            Selecione um serviço para ver os horários disponíveis.
          </p>
        )}
        <input type="hidden" name="startsAtIso" value={startsAtIso} />
      </div>

      {!encaixe && (
        <div className="space-y-2">
          <Label>Repetição</Label>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Repetição">
            {FREQUENCY_ORDER.map((f) => (
              <Chip
                key={f}
                type="button"
                selected={frequency === f}
                onClick={() => setFrequency(f)}
              >
                {FREQUENCY_LABELS[f]}
              </Chip>
            ))}
          </div>
          <input type="hidden" name="frequency" value={frequency} />

          {frequency !== 'NONE' && (
            <div className="space-y-2 pt-2">
              <Label>Quantas vezes</Label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Número de ocorrências">
                {RECURRENCE_OCCURRENCE_OPTIONS.map((n) => (
                  <Chip
                    key={n}
                    type="button"
                    selected={occurrences === n}
                    onClick={() => setOccurrences(n)}
                  >
                    {n}×
                  </Chip>
                ))}
              </div>
              <input type="hidden" name="occurrences" value={occurrences} />
              <p className="text-muted-foreground text-xs">
                Repete {FREQUENCY_LABELS[frequency].toLowerCase()} a partir do horário escolhido.
                Pulamos automaticamente datas ocupadas ou fora do expediente (limite de 90 dias).
              </p>
            </div>
          )}
        </div>
      )}

      {state && 'error' in state && state.error && (
        <p className="text-destructive text-sm">{state.error}</p>
      )}

      <div className="flex gap-2">
        <SubmitButton
          disabled={!serviceId || (encaixe ? !encaixeDate || !encaixeTime : !startsAtIso)}
        />
      </div>
    </form>
  );
}
