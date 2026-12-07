// Demo sign-in accounts for the sample workspace. These are public demo credentials, shown on
// the sign-in page and in the README. The check runs in the browser: it is a demo gate, not
// security. A real deployment would use the firm's single sign-on.

export interface DemoAccount {
  userId: string;
  email: string;
  password: string;
  note: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  { userId: 'u-avery', email: 'avery.chen@harborpoint.example', password: 'harbor-analyst-26', note: 'Underwrites deals and submits memos to IC' },
  { userId: 'u-morgan', email: 'morgan.ellis@harborpoint.example', password: 'harbor-principal-26', note: 'Approves or sends back IC memos' },
  { userId: 'u-riley', email: 'riley.okafor@harborpoint.example', password: 'harbor-analyst-26', note: 'Second analyst; owns several screening deals' },
];

export function checkDemoLogin(email: string, password: string): DemoAccount | null {
  const e = email.trim().toLowerCase();
  return DEMO_ACCOUNTS.find((a) => a.email === e && a.password === password) ?? null;
}
