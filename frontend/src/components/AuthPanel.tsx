import { useState, type FormEvent } from 'react';
import { confirm, login, register } from '../auth';

type Mode = 'login' | 'signup' | 'confirm';

export default function AuthPanel({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      if (mode === 'login') {
        await login(email, password);
        onDone();
      } else if (mode === 'signup') {
        await register(email, password);
        setInfo('Te enviamos un código de verificación a tu correo.');
        setMode('confirm');
      } else {
        await confirm(email, code);
        setInfo('Cuenta confirmada. Ahora inicia sesión.');
        setMode('login');
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const title = mode === 'login' ? 'Iniciar sesión' : mode === 'signup' ? 'Crear cuenta' : 'Confirmar cuenta';

  return (
    <div className="row justify-content-center">
      <div className="col-md-5">
        <div className="card shadow-sm">
          <div className="card-body">
            <h4 className="mb-3">{title}</h4>
            {info && <div className="alert alert-info">{info}</div>}
            {error && <div className="alert alert-danger">{error}</div>}
            <form onSubmit={submit}>
              <input className="form-control mb-2" type="email" placeholder="Correo"
                value={email} onChange={(e) => setEmail(e.target.value)} required />
              {mode !== 'confirm' && (
                <input className="form-control mb-2" type="password" placeholder="Contraseña (mín. 8, con números)"
                  value={password} onChange={(e) => setPassword(e.target.value)} required />
              )}
              {mode === 'confirm' && (
                <input className="form-control mb-2" placeholder="Código de verificación"
                  value={code} onChange={(e) => setCode(e.target.value)} required />
              )}
              <button className="btn btn-primary w-100">Continuar</button>
            </form>
            <div className="mt-3 small">
              {mode === 'login' ? (
                <button className="btn btn-link p-0" onClick={() => setMode('signup')}>¿No tienes cuenta? Regístrate</button>
              ) : (
                <button className="btn btn-link p-0" onClick={() => setMode('login')}>Ya tengo cuenta</button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
