import { confirmSignUp, fetchAuthSession, signIn, signOut, signUp } from 'aws-amplify/auth';

export interface Session {
  idToken: string;
  email: string;
  groups: string[];
}

/** Devuelve la sesión actual (o null si no hay usuario). Amplify renueva el token solo. */
export async function getSession(): Promise<Session | null> {
  try {
    const { tokens } = await fetchAuthSession();
    const id = tokens?.idToken;
    if (!id) return null;
    const groups = (id.payload['cognito:groups'] as unknown as string[] | undefined) ?? [];
    return { idToken: id.toString(), email: String(id.payload.email ?? ''), groups };
  } catch {
    return null;
  }
}

export const register = (email: string, password: string) =>
  signUp({ username: email, password, options: { userAttributes: { email } } });

export const confirm = (email: string, code: string) =>
  confirmSignUp({ username: email, confirmationCode: code });

export async function login(email: string, password: string) {
  await signOut().catch(() => undefined); // por si había otra sesión abierta
  const result = await signIn({ username: email, password });
  if (result.nextStep.signInStep !== 'DONE') {
    throw new Error(`Falta un paso para iniciar sesión: ${result.nextStep.signInStep}`);
  }
}

export const logout = () => signOut();
