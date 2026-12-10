import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { api, type Workshop, type WorkshopInput } from '../api';

const empty: WorkshopInput = {
  name: '', description: '', category: '', location: '', startAt: '', endAt: '', capacity: 20,
};

// <input type="datetime-local"> usa hora local sin zona; la API usa ISO-8601
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const toIso = (local: string) => new Date(local).toISOString();

export default function AdminPanel() {
  const [items, setItems] = useState<Workshop[]>([]);
  const [form, setForm] = useState<WorkshopInput>(empty);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const load = async () => setItems((await api.list({ fresh: true })).items);

  useEffect(() => {
    load().catch((err: Error) => setMsg(err.message));
  }, []);

  const set = (key: keyof WorkshopInput) =>
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [key]: key === 'capacity' ? Number(e.target.value) : e.target.value });

  async function save(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const body = { ...form, startAt: toIso(form.startAt), endAt: toIso(form.endAt) };
    try {
      if (editingId) await api.update(editingId, body);
      else await api.create(body);
      setForm(empty);
      setEditingId(null);
      setMsg('Guardado correctamente.');
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  function edit(w: Workshop) {
    setEditingId(w.id);
    setForm({
      name: w.name, description: w.description, category: w.category, location: w.location,
      startAt: toLocalInput(w.startAt), endAt: toLocalInput(w.endAt), capacity: w.capacity,
    });
  }

  async function cancelWorkshop(w: Workshop) {
    if (!window.confirm(`¿Cancelar "${w.name}"? Se avisará por correo a los inscritos.`)) return;
    try {
      await api.cancel(w.id);
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  async function upload(w: Workshop, file: File) {
    try {
      const { uploadUrl } = await api.brochureUploadUrl(w.id, file.type);
      const res = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      setMsg(res.ok ? `Brochure de "${w.name}" subido.` : `Error al subir el brochure (${res.status}).`);
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  return (
    <div className="row g-4">
      <div className="col-lg-5">
        <div className="card shadow-sm">
          <div className="card-body">
            <h5>{editingId ? 'Editar taller' : 'Nuevo taller'}</h5>
            <form onSubmit={save}>
              <input className="form-control mb-2" placeholder="Nombre" value={form.name} onChange={set('name')} required />
              <textarea className="form-control mb-2" placeholder="Descripción" value={form.description} onChange={set('description')} required />
              <input className="form-control mb-2" placeholder="Categoría (ej: cloud)" value={form.category} onChange={set('category')} required />
              <input className="form-control mb-2" placeholder="Lugar" value={form.location} onChange={set('location')} required />
              <label className="form-label small mb-0">Inicio</label>
              <input className="form-control mb-2" type="datetime-local" value={form.startAt} onChange={set('startAt')} required />
              <label className="form-label small mb-0">Fin</label>
              <input className="form-control mb-2" type="datetime-local" value={form.endAt} onChange={set('endAt')} required />
              <label className="form-label small mb-0">Cupos</label>
              <input className="form-control mb-3" type="number" min={1} value={form.capacity} onChange={set('capacity')} required />
              <button className="btn btn-success me-2">{editingId ? 'Guardar cambios' : 'Crear'}</button>
              {editingId && (
                <button type="button" className="btn btn-secondary" onClick={() => { setEditingId(null); setForm(empty); }}>
                  Cancelar edición
                </button>
              )}
            </form>
            {msg && <div className="alert alert-info mt-3 mb-0">{msg}</div>}
          </div>
        </div>
      </div>

      <div className="col-lg-7">
        <table className="table table-sm align-middle">
          <thead>
            <tr><th>Taller</th><th>Inicio</th><th>Inscritos</th><th /></tr>
          </thead>
          <tbody>
            {items.map((w) => (
              <tr key={w.id}>
                <td>{w.name} {w.status === 'cancelled' && <span className="badge bg-danger">Cancelado</span>}</td>
                <td className="small">{new Date(w.startAt).toLocaleString()}</td>
                <td>{w.registeredCount}/{w.capacity}</td>
                <td className="text-end text-nowrap">
                  <button className="btn btn-outline-primary btn-sm me-1" onClick={() => edit(w)}>Editar</button>
                  <label className="btn btn-outline-secondary btn-sm me-1 mb-0">
                    Brochure
                    <input type="file" hidden accept="application/pdf,image/png,image/jpeg"
                      onChange={(e) => e.target.files?.[0] && upload(w, e.target.files[0])} />
                  </label>
                  {w.status === 'scheduled' && (
                    <button className="btn btn-outline-danger btn-sm" onClick={() => cancelWorkshop(w)}>Cancelar</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
