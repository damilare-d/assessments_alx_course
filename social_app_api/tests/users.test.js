const request = require('supertest');
const { connect, closeDatabase, clearDatabase } = require('./testUtils');
const app = require('../src/app');

beforeAll(async () => connect());
afterEach(async () => clearDatabase());
afterAll(async () => closeDatabase());

async function registerUser(overrides = {}) {
  const user = {
    first_name: 'Test',
    last_name: 'User',
    username: 'testuser',
    email: 'test@example.com',
    password: 'password123',
    ...overrides,
  };
  const res = await request(app).post('/api/auth/signup').send(user);
  return { token: res.body.token, user: res.body.user };
}

describe('Follows', () => {
  it('allows a user to follow another user', async () => {
    const { token, user: userA } = await registerUser({ username: 'usera', email: 'a@example.com' });
    const { user: userB } = await registerUser({ username: 'userb', email: 'b@example.com' });

    const res = await request(app).post(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(201);
  });

  it('prevents a user from following themselves', async () => {
    const { token, user: userA } = await registerUser({ username: 'usera2', email: 'a2@example.com' });

    const res = await request(app).post(`/api/users/${userA._id}/follow`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
  });

  it('prevents following the same user more than once', async () => {
    const { token } = await registerUser({ username: 'usera3', email: 'a3@example.com' });
    const { user: userB } = await registerUser({ username: 'userb3', email: 'b3@example.com' });

    await request(app).post(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);
    const res = await request(app).post(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(409);
  });

  it('allows a user to unfollow someone they follow', async () => {
    const { token } = await registerUser({ username: 'usera4', email: 'a4@example.com' });
    const { user: userB } = await registerUser({ username: 'userb4', email: 'b4@example.com' });

    await request(app).post(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);
    const res = await request(app).delete(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
  });

  it('returns 404 when unfollowing someone not followed', async () => {
    const { token } = await registerUser({ username: 'usera5', email: 'a5@example.com' });
    const { user: userB } = await registerUser({ username: 'userb5', email: 'b5@example.com' });

    const res = await request(app).delete(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(404);
  });

  it('lists the users a user follows', async () => {
    const { token } = await registerUser({ username: 'usera6', email: 'a6@example.com' });
    const { user: userB } = await registerUser({ username: 'userb6', email: 'b6@example.com' });

    await request(app).post(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);
    const res = await request(app).get('/api/users/me/following').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.users).toHaveLength(1);
    expect(res.body.users[0].username).toBe('userb6');
  });

  it('lists the users following a user', async () => {
    const { token } = await registerUser({ username: 'usera7', email: 'a7@example.com' });
    const { token: tokenB, user: userB } = await registerUser({ username: 'userb7', email: 'b7@example.com' });

    await request(app).post(`/api/users/${userB._id}/follow`).set('Authorization', `Bearer ${token}`);
    const res = await request(app).get('/api/users/me/followers').set('Authorization', `Bearer ${tokenB}`);

    expect(res.status).toBe(200);
    expect(res.body.users).toHaveLength(1);
    expect(res.body.users[0].username).toBe('usera7');
  });

  it('requires authentication to follow', async () => {
    const { user: userB } = await registerUser({ username: 'userb8', email: 'b8@example.com' });
    const res = await request(app).post(`/api/users/${userB._id}/follow`);
    expect(res.status).toBe(401);
  });
});
