import { Layers3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export default function NotFound() {
  return <main className="login-shell">
    <div className="login-column">
      <div className="login-brand"><span data-ui="brand-mark" data-auth="" aria-hidden="true"><Layers3 /></span><span data-ui="brand-name">Neander Performance Reviews</span></div>
      <Card className="login-card">
        <div className="login-header">
          <h1>Page not found</h1>
          <p>This address is not part of your workspace.</p>
        </div>
        <div className="login-options">
          <Button variant="secondary" asChild><a href="/">Open your workspace</a></Button>
          <Button variant="ghost" asChild><a href="/login">Go to sign in</a></Button>
        </div>
      </Card>
      <p className="login-footer">Thoughtful feedback. Clear next steps.</p>
    </div>
  </main>;
}
