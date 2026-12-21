import { randomUUID } from 'node:crypto';
import { AppError } from '../../server/model';
import { claimIdentity, setTestIdentity } from '../../server/native-auth';
import { setTestPublisher } from '../../server/publisher';

type IdentityHooks = {
  beforeAuthenticate?: (email: string, password: string) => Promise<void> | undefined;
  beforeCreate?: (email: string, password: string) => Promise<void> | undefined;
};

export function useIdentityFixture({beforeAuthenticate, beforeCreate}: IdentityHooks = {}) {
  const accounts = new Map<string, { uid: string; email: string; password: string; disabled?: boolean }>();
  setTestIdentity({
    async authenticate(email,password) {
      await beforeAuthenticate?.(email,password);
      const user=accounts.get(email);
      if (!user || user.password!==password || user.disabled) throw new AppError('INVALID_CREDENTIALS',401);
      return user.uid;
    },
    async find(email) { return accounts.get(email); },
    async create(email,password) {
      await beforeCreate?.(email,password);
      if (accounts.has(email)) throw Object.assign(new Error('Account exists'), {code:'auth/email-already-exists'});
      const user={uid:randomUUID(),email,password};
      accounts.set(email,user);
      return user;
    },
    async account(uid) { return [...accounts.values()].find(user=>user.uid===uid); },
    async changePassword(uid,password) {
      const user=[...accounts.values()].find(user=>user.uid===uid);
      if (!user) throw new Error('Account missing');
      user.password=password;
    },
  });
  setTestPublisher({
    async claim(email,password,code) {
      if (code !== 'fictional-publisher-link') throw new AppError('PUBLISHER_LINK_INVALID',401);
      return claimIdentity(email,password);
    },
  });
  return accounts;
}
