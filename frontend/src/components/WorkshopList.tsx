import { useEffect, useState } from 'react';
import { api, type Workshop } from '../api';
import type { Session } from '../auth';

interface Props {
  session: Session | null;
  onNeedLogin: () => void;
}

export default function WorkshopList({ session, onNeedLogin }: Props) {
  const [items, setItems] = useState<Workshop[]>([]);
  const [nextToken, setNextToken] = useState<string>();
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'success' | 'danger'; text: string }>();

  async function load(reset = true, fresh = false) {
    setLoading(true);
    try {
      const res = await api.list({
        category: category || undefined,
        nextToken: reset ? undefined : nextToken,
        fresh,
      });
      setItems((prev) => (reset ? res.items : [...prev, ...res.items]));
      setNextToken(res.nextToken);
    } catch (err) {
      setMsg({ type: 'danger', text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function register(w: Workshop) {
    if (!session) return onNeedLogin();
    try {
      const r = await api.register(w.id);
      setMsg({
        type: 'success',
        text: r.status === 'already_registered'
          ? `Ya estabas inscrito en "${w.name}".`
          : `¡Inscripción confirmada en "${w.name}"! Revisa tu correo.`,
      });
      await load(true, true);
    } catch (err) {
      setMsg({ type: 'danger', text: (err as Error).message });
    }
  }

  async function openBrochure(w: Workshop) {
    try {
      const { url } = await api.brochureUrl(w.id);
      window.open(url, '_blank');
    } catch (err) {
      setMsg({ type: 'danger', text: (err as Error).message });
    }
  }

  return (
    <>
      <div className="d-flex gap-2 mb-3">
        <input className="form-control" placeholder="Filtrar por categoría (ej: cloud)"
          value={category} onChange={(e) => setCategory(e.target.value)} />
        <button className="btn btn-secondary" onClick={() => load()}>Buscar</button>
      </div>

      {msg && <div className={`alert alert-${msg.type}`}>{msg.text}</div>}

      <div className="row g-3">
        {items.map((w) => {
          const free = w.capacity - w.registeredCount;
          return (
            <div className="col-md-6 col-lg-4" key={w.id}>
              <div className="card h-100 shadow-sm">
                <div className="card-body">
                  <h5 className="card-title">
                    {w.name} {w.status === 'cancelled' && <span className="badge bg-danger">Cancelado</span>}
                  </h5>
                  <h6 className="card-subtitle mb-2 text-muted">{w.category} · {w.location}</h6>
                  <p className="card-text">{w.description}</p>
                  <p className="small mb-1">
                    {new Date(w.startAt).toLocaleString()} – {new Date(w.endAt).toLocaleTimeString()}
                  </p>
                  <p className="small mb-0">Cupos libres: {free} de {w.capacity}</p>
                </div>
                <div className="card-footer d-flex gap-2">
                  <button className="btn btn-primary btn-sm"
                    disabled={w.status !== 'scheduled' || free <= 0} onClick={() => register(w)}>
                    Inscribirme
                  </button>
                  {w.hasBrochure && (
                    <button className="btn btn-outline-secondary btn-sm" onClick={() => openBrochure(w)}>
                      Brochure
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {!loading && items.length === 0 && <p className="text-muted">No hay talleres todavía.</p>}
      {nextToken && <button className="btn btn-link mt-3" onClick={() => load(false)}>Cargar más</button>}
    </>
  );
}
