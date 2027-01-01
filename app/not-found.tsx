import { AccountPage } from './house/account';

export default function NotFound() {
  return <AccountPage title="Page not found" description="This address is not part of your workspace."
    options={<a data-action="secondary" href="/">Open your workspace</a>} />;
}
