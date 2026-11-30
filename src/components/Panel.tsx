/**
 * Panel del CEO — lista de hilos a la izquierda, conversación a la derecha.
 *
 * Espejo del chat del cliente, pero de solo lectura: el CEO MIRA.
 * Quien contesta es el cerebro. Si el Jefe quiere escribir, va por Telegram
 * al cerebro, no por aquí (el panel no habla en nombre del negocio).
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
  Tag,
  User,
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

  /* ---------------- pantalla de entrada ---------------- */
  if (!token) {
    return (
      <div className="min-h-screen chat-fondo flex items-center justify-center px-6">
        <form
          onSubmit={entrar}
          className="glass-card rounded-2xl p-8 w-full max-w-sm"
          autoComplete="off"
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
            Solo para el Jefe. Aquí se miran las conversaciones; el cerebro es quien contesta.
          </p>

          <label className="block text-xs uppercase tracking-wide text-slate-500 mb-2">
            Clave
          </label>
          <input
            type="password"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            className="w-full rounded-lg bg-white/5 border border-white/10 px-4 py-3 text-white placeholder:text-slate-600 focus:outline-none focus:border-neon-violet"
            placeholder="••••••••"
            autoFocus
          />

          {errorLogin && (
            <p className="flex items-center gap-2 text-red-400 text-sm mt-3">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {errorLogin}
            </p>
          )}

          <button
            type="submit"
            disabled={entrando}
            className="w-full mt-5 px-5 py-3 rounded-lg bg-gradient-to-r from-neon-violet to-neon-cyan text-white font-semibold disabled:opacity-50"
          >
            {entrando ? 'Abriendo…' : 'Entrar'}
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
    <div className="chat-fondo min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-dark-800/85 backdrop-blur">
        <div className="px-4 py-3 flex items-center gap-3">
          <Eye className="w-5 h-5 text-neon-violet" />
          <div className="flex-1 min-w-0">
            <p className="text-white font-semibold text-sm leading-tight">Panel</p>
            <p className="text-slate-500 text-xs">
              {hilos.length} conversaciones
              {sinLeer > 0 && <span className="text-neon-cyan"> · {sinLeer} con respuesta pendiente</span>}
            </p>
          </div>
          <button
            onClick={() => token && void cargarHilos(token)}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition"
            title="Actualizar"
          >
            <RefreshCw className={`w-4 h-4 ${cargandoHilos ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => void salir()}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition"
            title="Cerrar sesión"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* lista de hilos */}
        <aside
          className={`w-full md:w-80 md:border-r border-white/10 flex-col ${
            leadAbierto ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-3 border-b border-white/5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Buscar por nombre o texto…"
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
                  <div className="flex items-center gap-3 mt-1.5">
                    <span className="text-slate-600 text-[10px] font-mono truncate">
                      {h.lead_id}
                    </span>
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

        {/* conversación */}
        <section
          className={`flex-1 flex-col min-w-0 ${leadAbierto ? 'flex' : 'hidden md:flex'}`}
        >
          {!leadAbierto && (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="text-center">
                <Eye className="w-10 h-10 text-slate-700 mx-auto mb-4" />
                <p className="text-slate-500 text-sm">
                  Elige una conversación para verla.
                </p>
                <p className="text-slate-600 text-xs mt-2">
                  Solo lectura. El cerebro es quien responde al cliente.
                </p>
              </div>
            </div>
          )}

          {leadAbierto && (
            <>
              <div className="px-4 py-3 border-b border-white/10 bg-dark-800/60 flex items-center gap-3">
                <button
                  onClick={() => setLeadAbierto(null)}
                  className="md:hidden p-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-semibold text-sm truncate">
                    {hilos.find((h) => h.lead_id === leadAbierto)?.titulo ?? 'Conversación'}
                  </p>
                  <p className="text-slate-500 text-[11px] font-mono truncate">{leadAbierto}</p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-4 max-w-3xl w-full mx-auto">
                {mensajes.length === 0 && (
                  <p className="text-slate-600 text-sm text-center mt-10">Sin mensajes aún.</p>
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
                            className={`text-[10px] mt-1 ${
                              esCliente ? 'text-white/60' : 'text-slate-500'
                            } text-right`}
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

              {diag && (
                <div className="border-t border-white/10 bg-dark-800/60 px-4 py-3 max-w-3xl w-full mx-auto">
                  <p className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-emerald-400 mb-2">
                    <FileText className="w-3.5 h-3.5" /> Diagnóstico
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <p className="text-slate-400">
                      <Tag className="w-3 h-3 inline mr-1" />
                      <span className="text-white">{diag.nombre ?? 'Sin nombre'}</span>
                      {diag.telefono && <span className="text-slate-500"> · {diag.telefono}</span>}
                    </p>
                    <p className="text-slate-400">
                      Inversión: <span className="text-white">{diag.inversion ?? 'sin definir'}</span>
                    </p>
                    <p className="text-slate-400 sm:col-span-2">
                      <span className="text-slate-500">Dolor:</span>{' '}
                      <span className="text-slate-200">“{diag.dolor}”</span>
                    </p>
                    {diag.intentos && (
                      <p className="text-slate-400 sm:col-span-2">
                        <span className="text-slate-500">Intentos:</span> {diag.intentos}
                      </p>
                    )}
                    {diag.impacto && (
                      <p className="text-slate-400 sm:col-span-2">
                        <span className="text-slate-500">Si no lo resuelve:</span> {diag.impacto}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
