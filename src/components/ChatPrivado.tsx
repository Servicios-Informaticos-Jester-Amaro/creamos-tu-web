import { useEffect, useRef, useState } from 'react';
import { Send, ArrowLeft, ShieldCheck } from 'lucide-react';
import {
  agregarMensaje,
  conversacionActiva,
  crearConversacion,
  leadValido,
  marcarActiva,
  obtenerConversacion,
  type Conversacion,
} from '../lib/chat';

const SALUDO =
  'Hola, soy el asistente de Creamos Tu Web. Cuéntame: ¿en qué te puedo ayudar hoy?';

/** Preguntas de respaldo mientras el cerebro del VPS 2 no está conectado (paso 3). */
const RESPUESTAS_PUENTE = [
  'Entiendo. ¿Hace cuánto te pasa eso?',
  'Gracias por contarme. ¿Qué has intentado hasta ahora para resolverlo?',
  'Anotado. ¿Qué tipo de negocio tienes?',
  'Perfecto. Le paso esto al equipo comercial para que te contacten con una propuesta. ¿Te parece?',
];

function esperar(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

export default function ChatPrivado() {
  const [conv, setConv] = useState<Conversacion | null>(null);
  const [leadInvalido, setLeadInvalido] = useState(false);
  const [texto, setTexto] = useState('');
  const [escribiendo, setEscribiendo] = useState(false);
  const [puente, setPuente] = useState(0);
  const fondoRef = useRef<HTMLDivElement>(null);

  // Arranque: toma el lead de la URL, o retoma la conversacion guardada.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const lead = params.get('lead') ?? conversacionActiva();

    if (!lead || !leadValido(lead)) {
      setLeadInvalido(true);
      return;
    }

    const existente = obtenerConversacion(lead);
    if (existente) {
      setConv(existente);
      marcarActiva(lead);
      return;
    }

    setConv(crearConversacion(lead, SALUDO));
    marcarActiva(lead);
  }, []);

  // Mantiene la vista abajo cuando entran mensajes.
  useEffect(() => {
    if (fondoRef.current) {
      fondoRef.current.scrollTop = fondoRef.current.scrollHeight;
    }
  }, [conv, escribiendo]);

  // En movil, cuando el teclado se abre o cierra, la ventana cambia de alto.
  // Hay que volver a bajar la vista para que el ultimo mensaje no quede tapado.
  useEffect(() => {
    const bajar = () => {
      requestAnimationFrame(() => {
        if (fondoRef.current) {
          fondoRef.current.scrollTop = fondoRef.current.scrollHeight;
        }
      });
    };
    const vv = window.visualViewport;
    vv?.addEventListener('resize', bajar);
    window.addEventListener('resize', bajar);
    return () => {
      vv?.removeEventListener('resize', bajar);
      window.removeEventListener('resize', bajar);
    };
  }, []);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const limpio = texto.trim();
    if (!limpio || !conv || escribiendo) return;

    setTexto('');
    const actualizada = agregarMensaje(conv.lead, 'cliente', limpio);
    if (actualizada) setConv({ ...actualizada });

    setEscribiendo(true);
    // Retardo humano del protocolo anti-baneo: 8-22 s bajados a algo usable en web.
    await esperar(1200 + Math.random() * 900);
    setEscribiendo(false);

    const respuesta = RESPUESTAS_PUENTE[Math.min(puente, RESPUESTAS_PUENTE.length - 1)];
    setPuente((n) => n + 1);
    const conRespuesta = agregarMensaje(conv.lead, 'cerebro', respuesta);
    if (conRespuesta) setConv({ ...conRespuesta });
  }

  if (leadInvalido) {
    return (
      <div className="min-h-screen chat-fondo flex items-center justify-center px-6">
        <div className="glass-card rounded-2xl p-8 max-w-md text-center">
          <h1 className="text-xl font-semibold text-white mb-3">Este enlace no es válido</h1>
          <p className="text-slate-400 text-sm mb-6">
            El enlace que abriste está incompleto. Pídele a tu asesor que te lo envíe de nuevo.
          </p>
          <a
            href="/"
            className="inline-block px-5 py-2.5 rounded-lg bg-neon-violet text-white text-sm font-medium hover:opacity-90 transition"
          >
            Volver al inicio
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-pantalla chat-fondo flex flex-col">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-dark-800/80 backdrop-blur">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <a
            href="/"
            aria-label="Volver"
            className="p-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition"
          >
            <ArrowLeft className="w-5 h-5" />
          </a>
          <div className="flex-1 min-w-0">
            <p className="text-white font-semibold text-base truncate">Creamos Tu Web</p>
            <p className="text-sm text-emerald-400 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              En línea · responde al instante
            </p>
          </div>
          <ShieldCheck className="w-4 h-4 text-slate-500" aria-hidden="true" />
        </div>
      </header>

      <div ref={fondoRef} className="flex-1 overflow-y-auto overscroll-contain">
        <div className="max-w-3xl mx-auto px-4 py-6 space-y-3">
          {conv?.mensajes.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.autor === 'cliente' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={
                  m.autor === 'cliente'
                    ? 'max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-sm px-4 py-3 chat-burbuja-propia burbuja-entra text-white text-[15px] sm:text-base leading-relaxed'
                    : 'max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-bl-sm px-4 py-3 bg-white/[0.07] border border-white/10 burbuja-entra text-slate-100 text-[15px] sm:text-base leading-relaxed'
                }
              >
                {m.texto}
              </div>
            </div>
          ))}

          {escribiendo && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-sm px-4 py-3 bg-white/5 border border-white/10">
                <span className="flex gap-1" aria-label="Escribiendo">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <form
        onSubmit={enviar}
        className="chat-barra border-t border-white/10 bg-dark-800/90 backdrop-blur"
      >
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-end gap-2">
          <label htmlFor="mensaje" className="sr-only">
            Escribe tu mensaje
          </label>
          <textarea
            id="mensaje"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void enviar(e);
              }
            }}
            rows={1}
            maxLength={1500}
            placeholder="Escribe tu mensaje..."
            className="flex-1 resize-none px-4 py-3 rounded-xl bg-white/[0.07] border border-white/10 text-white placeholder-slate-400 focus:border-neon-violet focus:outline-none focus:ring-1 focus:ring-neon-violet transition text-[15px] sm:text-base"
          />
          <button
            type="submit"
            disabled={!texto.trim() || escribiendo}
            aria-label="Enviar"
            className="p-3 rounded-xl bg-neon-violet text-white disabled:opacity-40 hover:opacity-90 transition"
          >
            <Send className="w-5 h-5" />
          </button>
        </div>
        <p className="max-w-3xl mx-auto px-4 pb-3 text-[11px] text-slate-600">
          Conversación privada de Creamos Tu Web · Servicios Informáticos Jester Amaro, F.P.
        </p>
      </form>
    </div>
  );
}
