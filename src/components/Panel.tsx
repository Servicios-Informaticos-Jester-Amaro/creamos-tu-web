/**
 * Panel del CEO — barra de iconos a la izquierda, chat al lado y ficha del
 * cliente superpuesta encima del chat con flecha de regreso.
 *
 * Espejo del chat del cliente, de solo lectura: el CEO MIRA. Quien responde
 * es el cerebro. La ficha se abre encima (no cambia de pantalla) para poder
 * volver al chat con "← Atrás" sin perder nada.
 *
 * Funciona igual en el teléfono: la barra son 56 px y el chat se queda con
 * el resto. En pantallas grandes, la lista de hilos acompaña como columna.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  FileText,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  User,
  X,
} from 'lucide-react';
import {
  abrirPanel,
  cerrarPanel,
  diaVe,
  horaVe,
  leerDiagnosticoPanel,
  leerHilo,
  listarHilos,
  tokenGuardado,
  type DiagnosticoPanel,
  type HiloPanel,
  type MensajePanel,
} from '../lib/panel';

const REFRESCO_MS = 5000;

/* Etiqueta y color de cada estado del hilo. Solo lectura: aquí no se escribe. */
const ESTADOS: Record<string, { texto: string; clase: string }> = {
  nueva: { texto: 'Nueva', clase: 'bg-neon-cyan/15 text-neon-cyan border-neon-cyan/30' },
  contactado: { texto: 'Contactado', clase: 'bg-amber-400/15 text-amber-300 border-amber-400/30' },
  cotizado: { texto: 'Cotizado', clase: 'bg-neon-violet/15 text-neon-violet border-neon-violet/30' },
  ganado: { texto: 'Ganado', clase: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30' },
  perdido: { texto: 'Perdido', clase: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
};

function Etiqueta({ estado }: { estado: string }) {
  const e = ESTADOS[estado] ?? ESTADOS.nueva;
  return (
    <span
      className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${e.clase}`}
    >
      {e.texto}
    </span>
  );
}

export default function Panel() {
  const [token, setToken] = useState<string | null>(null);
  const [clave, setClave] = useState('');
  const [errorLogin, setErrorLogin] = useState('');
  const [entrando, setEntrando] = useState(false);

  const [hilos, setHilos] = useState<HiloPanel[]>([]);
  const [cargandoHilos, setCargandoHilos] = useState(false);
  const [vista, setVista] = useState<'vacio' | 'error'>('vacio');

  const [leadAbierto, setLeadAbierto] = useState<string | null>(null);
  const [mensajes, setMensajes] = useState<MensajePanel[]>([]);
  const [diag, setDiag] = useState<DiagnosticoPanel | null>(null);
  const [fichaAbierta, setFichaAbierta] = useState(false);
  const [filtro, setFiltro] = useState('');

  const finRef = useRef<HTMLDivElement | null>(null);

  /* ---- sesión guardada ---- */
  useEffect(() => {
    const t = tokenGuardado();
    if (t) setToken(t);
  }, []);

  const salir = useCallback(async () => {
    await cerrarPanel();
    setToken(null);
    setHilos([]);
    setMensajes([]);
    setLeadAbierto(null);
    setDiag(null);
    setFichaAbierta(false);
  }, []);

  const cargarHilos = useCallback(
    async (t: string) => {
      setCargandoHilos(true);
      const datos = await listarHilos(t);
      setCargandoHilos(false);

      if (datos === null) {
        setVista('error');
        return;
      }
      setVista('vacio');
      setHilos(datos);

      // El token que el servidor acepta es el único que sirve: si la base
      // deja de responder 0 hilos y no hay sesión, hay que volver a entrar.
      if (datos.length === 0) {
        const prueba = await listarHilos(t);
        if (prueba === null) {
          await salir();
        }
      }
    },
    [salir],
  );

  useEffect(() => {
    if (!token) return;
    void cargarHilos(token);
    const id = window.setInterval(() => void cargarHilos(token), REFRESCO_MS);
    return () => window.clearInterval(id);
  }, [token, cargarHilos]);

  /* ---- hilo abierto ---- */
  const abrirHilo = useCallback(
    async (lead: string) => {
      setLeadAbierto(lead);
      setFichaAbierta(false);
      setMensajes([]);
      setDiag(null);
      if (!token) return;

      const [ms, d] = await Promise.all([leerHilo(token, lead), leerDiagnosticoPanel(lead)]);
      setMensajes(ms ?? []);
      setDiag(d);
    },
    [token],
  );

  useEffect(() => {
    if (!token || !leadAbierto) return;
    const id = window.setInterval(async () => {
      const ms = await leerHilo(token, leadAbierto);
      if (ms) setMensajes(ms);
    }, REFRESCO_MS);
    return () => window.clearInterval(id);
  }, [token, leadAbierto]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ block: 'end' });
  }, [mensajes]);

  /* ---- login ---- */
  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clave.trim()) return;
    setEntrando(true);
    setErrorLogin('');
    const t = await abrirPanel(clave.trim());
    setEntrando(false);
    if (!t) {
      setErrorLogin('Esa clave no abre el panel.');
      return;
    }
    setClave('');
    setToken(t);
  };

  const visibles = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    if (!f) return hilos;
    return hilos.filter(
      (h) =>
        h.titulo.toLowerCase().includes(f) ||
        h.lead_id.toLowerCase().includes(f) ||
        (h.ultimo_texto ?? '').toLowerCase().includes(f),
    );
  }, [hilos, filtro]);

  const sinLeer = useMemo(
    () => hilos.filter((h) => h.ultimo_autor === 'cliente').length,
    [hilos],
  );

  const hiloActual = useMemo(
    () => hilos.find((h) => h.lead_id === leadAbierto) ?? null,
    [hilos, leadAbierto],
  );

  /* ---------------- pantalla de entrada ---------------- */
  if (!token) {
    return (
      <div className="min-h-screen chat-fondo flex items-center justify-center px-6">
        <form
          onSubmit={entrar}
          className="glass-card rounded-2xl p-8 w-full max-w-sm"
        >
          <div className="flex items-center gap-3 mb-1">
            <div className="w-10 h-10 rounded-xl bg-neon-violet/20 flex items-center justify-center">
              <Eye className="w-5 h-5 text-neon-violet" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white leading-tight">Panel</h1>
              <p className="text-slate-500 text-xs">Creamos Tu Web</p>
            </div>
          </div>

          <p className="text-slate-400 text-sm mt-4 mb-5">
            Escribe la clave para ver las conversaciones del chat.
          </p>

          <label className="block text-xs uppercase tracking-wide text-slate-500 mb-2">
            Clave
          </label>
          <input
            type="password"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            autoFocus
            autoComplete="current-password"
            className="w-full rounded-lg bg-white/5 border border-white/10 px-4 py-3 text-white placeholder:text-slate-600 focus:outline-none focus:border-neon-violet"
            placeholder="••••••••"
          />

          {errorLogin && (
            <p className="flex items-center gap-2 text-red-400 text-sm mt-3">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {errorLogin}
            </p>
          )}

          <button
            type="submit"
            disabled={entrando || !clave.trim()}
            className="w-full mt-5 px-5 py-3 rounded-lg bg-gradient-to-r from-neon-violet to-neon-cyan text-white font-semibold disabled:opacity-50"
          >
            {entrando ? 'Entrando…' : 'Entrar'}
          </button>

          <p className="text-slate-600 text-xs mt-5 text-center">
            La sesión dura 12 horas y se puede cerrar cuando quieras.
          </p>
        </form>
      </div>
    );
  }

  /* ---------------- panel ---------------- */
  return (
    <div className="chat-fondo h-screen flex flex-col overflow-hidden">
      <header className="shrink-0 border-b border-white/10 bg-dark-800/85 backdrop-blur">
        <div className="px-4 py-2.5 flex items-center gap-3">
          <Eye className="w-5 h-5 text-neon-violet" />
          <div className="flex-1 min-w-0">
            <p className="text-white font-semibold text-sm leading-tight">Panel</p>
            <p className="text-slate-500 text-xs truncate">
              {hilos.length} conversaciones
              {sinLeer > 0 && <span className="text-neon-cyan"> · {sinLeer} pendiente(s)</span>}
            </p>
          </div>
          <button
            onClick={() => token && void cargarHilos(token)}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition"
            title="Actualizar"
          >
            <RefreshCw className={`w-4 h-4 ${cargandoHilos ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* barra delgada de iconos: siempre visible, también en el teléfono */}
        <nav className="shrink-0 w-14 border-r border-white/10 bg-dark-800/60 flex flex-col items-center py-3 gap-1">
          <button
            onClick={() => {
              setLeadAbierto(null);
              setFichaAbierta(false);
            }}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition relative ${
              !leadAbierto
                ? 'bg-neon-violet/20 text-neon-violet'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
            title="Conversaciones"
          >
            <MessageSquare className="w-5 h-5" />
            {sinLeer > 0 && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-neon-cyan" />
            )}
          </button>

          <button
            onClick={() => setFichaAbierta((v) => !v)}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition ${
              fichaAbierta
                ? 'bg-neon-cyan/20 text-neon-cyan'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
            title={leadAbierto ? 'Ficha del cliente' : 'Ficha del cliente (abre una conversación)'}
          >
            <User className="w-5 h-5" />
          </button>

          <div className="flex-1" />

          <button
            onClick={() => void salir()}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition"
            title="Cerrar sesión"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </nav>

        {/* lista de hilos: encima en el teléfono, como columna en escritorio */}
        <aside
          className={`${leadAbierto ? 'hidden md:flex' : 'flex'} w-full md:w-72 shrink-0 border-r border-white/10 flex-col min-h-0`}
        >
          <div className="p-3 border-b border-white/5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Buscar…"
                className="w-full rounded-lg bg-white/5 border border-white/10 pl-9 pr-3 py-2 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-neon-violet/60"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {vista === 'error' && (
              <div className="p-6 text-center">
                <AlertCircle className="w-6 h-6 text-red-400 mx-auto mb-2" />
                <p className="text-slate-400 text-sm">No pude leer la base.</p>
                <button
                  onClick={() => token && void cargarHilos(token)}
                  className="mt-3 text-neon-cyan text-sm underline"
                >
                  Reintentar
                </button>
              </div>
            )}

            {vista !== 'error' && visibles.length === 0 && (
              <div className="p-8 text-center">
                <MessageSquare className="w-7 h-7 text-slate-600 mx-auto mb-3" />
                <p className="text-slate-500 text-sm">
                  {hilos.length === 0
                    ? 'Todavía nadie ha escrito al chat.'
                    : 'Ningún hilo coincide con la búsqueda.'}
                </p>
              </div>
            )}

            {visibles.map((h) => {
              const nuevo = h.ultimo_autor === 'cliente';
              const activo = h.lead_id === leadAbierto;
              return (
                <button
                  key={h.lead_id}
                  onClick={() => void abrirHilo(h.lead_id)}
                  className={`w-full text-left px-4 py-3 border-b border-white/5 transition ${
                    activo ? 'bg-white/10' : 'hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-white text-sm font-medium truncate flex-1">
                      {h.titulo}
                    </span>
                    <span className="text-slate-500 text-[11px] shrink-0">
                      {h.ultima_hora ? horaVe(h.ultima_hora) : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <p className="text-slate-400 text-xs truncate flex-1">
                      {h.ultimo_autor === 'cerebro' ? '↩ ' : ''}
                      {h.ultimo_texto ?? '—'}
                    </p>
                    {nuevo && (
                      <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-neon-cyan/20 text-neon-cyan font-semibold">
                        NUEVO
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-1.5">
                    <Etiqueta estado={h.estado} />
                    {h.tiene_diag && (
                      <span className="flex items-center gap-1 text-[10px] text-emerald-400">
                        <FileText className="w-3 h-3" /> diagnóstico
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* chat + ficha superpuesta */}
        <section className="relative flex-1 flex flex-col min-w-0 min-h-0">
          {!leadAbierto && (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="text-center">
                <Eye className="w-10 h-10 text-slate-700 mx-auto mb-4" />
                <p className="text-slate-500 text-sm">Elige una conversación para verla.</p>
                <p className="text-slate-600 text-xs mt-2">
                  Solo lectura. El cerebro es quien responde al cliente.
                </p>
              </div>
            </div>
          )}

          {leadAbierto && (
            <>
              <div className="shrink-0 px-4 py-3 border-b border-white/10 bg-dark-800/60 flex items-center gap-2">
                <button
                  onClick={() => {
                    setLeadAbierto(null);
                    setFichaAbierta(false);
                  }}
                  className="md:hidden p-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
                  title="Volver a la lista"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-semibold text-sm truncate">
                    {hiloActual?.titulo ?? 'Conversación'}
                  </p>
                  <p className="text-slate-500 text-[11px] font-mono truncate">{leadAbierto}</p>
                </div>
                <Etiqueta estado={hiloActual?.estado ?? 'nueva'} />
                <button
                  onClick={() => setFichaAbierta((v) => !v)}
                  className="p-2 rounded-lg text-slate-400 hover:text-neon-cyan hover:bg-white/5 transition"
                  title="Ficha del cliente"
                >
                  <User className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-4 w-full">
                <div className="max-w-3xl mx-auto">
                  {mensajes.length === 0 && (
                    <p className="text-slate-600 text-sm text-center mt-10">
                      Sin mensajes aún.
                    </p>
                  )}

                  {mensajes.map((m, i) => {
                    const anterior = i > 0 ? mensajes[i - 1] : null;
                    const cambiaDia = !anterior || diaVe(anterior.creada) !== diaVe(m.creada);
                    const esCliente = m.autor === 'cliente';
                    return (
                      <div key={m.id}>
                        {cambiaDia && (
                          <div className="flex justify-center my-4">
                            <span className="text-[11px] text-slate-500 bg-white/5 px-3 py-1 rounded-full">
                              {diaVe(m.creada)}
                            </span>
                          </div>
                        )}
                        <div className={`flex mb-2 ${esCliente ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${
                              esCliente
                                ? 'bg-neon-violet text-white rounded-br-md'
                                : 'bg-white/10 text-slate-100 rounded-bl-md'
                            }`}
                          >
                            {!esCliente && (
                              <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-neon-cyan mb-1">
                                <User className="w-3 h-3" /> Cerebro
                              </p>
                            )}
                            <p className="text-sm whitespace-pre-wrap break-words">{m.texto}</p>
                            <p
                              className={`text-[10px] mt-1 text-right ${
                                esCliente ? 'text-white/60' : 'text-slate-500'
                              }`}
                            >
                              {horaVe(m.creada)}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={finRef} />
                </div>
              </div>
            </>
          )}

          {/* ficha superpuesta: se monta encima del chat, no cambia de pantalla */}
          {fichaAbierta && !leadAbierto && (
            <div className="absolute inset-0 z-30 bg-dark-800/95 backdrop-blur flex flex-col">
              <div className="shrink-0 px-4 py-3 border-b border-white/10 flex items-center gap-2">
                <button
                  onClick={() => setFichaAbierta(false)}
                  className="p-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition"
                  title="Volver"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <p className="text-white font-semibold text-sm flex-1">Ficha del cliente</p>
                <button
                  onClick={() => setFichaAbierta(false)}
                  className="p-2 rounded-lg text-slate-500 hover:text-white hover:bg-white/5 transition"
                  title="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 flex items-center justify-center p-8">
                <div className="text-center max-w-xs">
                  <MessageSquare className="w-10 h-10 text-slate-700 mx-auto mb-4" />
                  <p className="text-slate-300 text-sm font-medium">Abre una conversación primero</p>
                  <p className="text-slate-500 text-xs mt-2">
                    Elige un cliente de la lista para ver su ficha.
                  </p>
                  <button
                    onClick={() => setFichaAbierta(false)}
                    className="mt-5 px-4 py-2 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-sm hover:bg-white/10 transition"
                  >
                    Ver conversaciones
                  </button>
                </div>
              </div>
            </div>
          )}

          {fichaAbierta && leadAbierto && (
            <div className="absolute inset-0 z-30 bg-dark-800/95 backdrop-blur flex flex-col">
              <div className="shrink-0 px-4 py-3 border-b border-white/10 flex items-center gap-2">
                <button
                  onClick={() => setFichaAbierta(false)}
                  className="p-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition"
                  title="Volver al chat"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-semibold text-sm truncate">
                    {diag?.nombre ?? hiloActual?.titulo ?? 'Ficha del cliente'}
                  </p>
                  <p className="text-slate-500 text-[11px]">Ficha del cliente</p>
                </div>
                <button
                  onClick={() => setFichaAbierta(false)}
                  className="p-2 rounded-lg text-slate-500 hover:text-white hover:bg-white/5 transition"
                  title="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                <div className="max-w-xl mx-auto space-y-3">
                  <div className="glass-card rounded-xl p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-white font-semibold">
                          {diag?.nombre ?? 'Sin nombre todavía'}
                        </p>
                        {diag?.telefono && (
                          <p className="text-slate-400 text-sm mt-0.5">{diag.telefono}</p>
                        )}
                        <p className="text-slate-600 text-[11px] font-mono mt-1">{leadAbierto}</p>
                      </div>
                      <Etiqueta estado={hiloActual?.estado ?? 'nueva'} />
                    </div>
                  </div>

                  {!diag && (
                    <div className="rounded-xl border border-white/10 p-4 text-center">
                      <p className="text-slate-400 text-sm">
                        Este cliente aún no llenó el diagnóstico.
                      </p>
                      <p className="text-slate-600 text-xs mt-1">
                        Cuando lo haga, aquí verás su dolor y su inversión.
                      </p>
                    </div>
                  )}

                  {diag && (
                    <div className="glass-card rounded-xl divide-y divide-white/5">
                      <div className="px-4 py-3">
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                          Qué le duele
                        </p>
                        <p className="text-slate-200 text-sm">“{diag.dolor}”</p>
                      </div>
                      <div className="px-4 py-3">
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                          Inversión prevista
                        </p>
                        <p className="text-white text-sm">{diag.inversion ?? 'sin definir'}</p>
                      </div>
                      {diag.intentos && (
                        <div className="px-4 py-3">
                          <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                            Qué intentó antes
                          </p>
                          <p className="text-slate-200 text-sm">{diag.intentos}</p>
                        </div>
                      )}
                      {diag.impacto && (
                        <div className="px-4 py-3">
                          <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                            Si no lo resuelve
                          </p>
                          <p className="text-slate-200 text-sm">{diag.impacto}</p>
                        </div>
                      )}
                      <div className="px-4 py-3">
                        <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                          Diagnóstico llenado
                        </p>
                        <p className="text-slate-400 text-sm">
                          {diaVe(diag.creada)} · {horaVe(diag.creada)}
                        </p>
                      </div>
                    </div>
                  )}

                  <p className="text-slate-600 text-xs text-center px-4">
                    Solo lectura. Para marcar el estado o responder, se hace por el cerebro.
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
