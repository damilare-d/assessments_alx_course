import { api, auth, registerUser } from '../helpers';

describe('Auth', () => {
  it('registers, logs in and returns the current user without the password', async () => {
    const reg = await api()
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'ADA@Example.com', password: 'password123', role: 'creator' })
      .expect(201);
    expect(reg.body.data.user.email).toBe('ada@example.com');
    expect(reg.body.data.user.password).toBeUndefined();

    const login = await api().post('/api/auth/login').send({ email: 'ada@example.com', password: 'password123' }).expect(200);
    const me = await api().get('/api/auth/me').set(auth(login.body.data.token)).expect(200);
    expect(me.body.data.role).toBe('creator');
  });

  it('rejects duplicate emails, bad passwords, invalid roles and missing tokens', async () => {
    await registerUser('eventee', { email: 'dup@example.com' });
    await api().post('/api/auth/register').send({ name: 'Xavier', email: 'dup@example.com', password: 'password123', role: 'eventee' }).expect(409);
    await api().post('/api/auth/login').send({ email: 'dup@example.com', password: 'wrongpass' }).expect(401);
    const bad = await api().post('/api/auth/register').send({ name: 'Y', email: 'y@example.com', password: 'short', role: 'admin' }).expect(400);
    expect(bad.body.details.map((d: { field: string }) => d.field).sort()).toEqual(['name', 'password', 'role']);
    await api().get('/api/auth/me').expect(401);
    await api().get('/api/auth/me').set(auth('not-a-jwt')).expect(401);
  });
});
