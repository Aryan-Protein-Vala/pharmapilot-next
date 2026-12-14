import { platformEnabled } from '@/lib/platform-db';
import LoginForm from './LoginForm';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ workspace?: string | string[] }> }) {
  const platform = platformEnabled();
  const { workspace } = await searchParams;
  return <LoginForm platform={platform} workspace={typeof workspace === 'string' ? workspace.slice(0, 40) : ''} />;
}
