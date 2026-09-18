const request = require('supertest');
const { connect, closeDatabase, clearDatabase } = require('./testUtils');
const app = require('../src/app');

beforeAll(async () => connect());
afterEach(async () => clearDatabase());
afterAll(async () => closeDatabase());

async function registerUser(overrides = {}) {
  const user = {
    first_name: 'Grace',
    last_name: 'Hopper',
    username: 'grace',
    email: 'grace@example.com',
    password: 'password123',
    ...overrides,
  };
  const res = await request(app).post('/api/auth/signup').send(user);
  return { token: res.body.token, user: res.body.user };
}

async function createPost(token, overrides = {}) {
  const res = await request(app)
    .post('/api/posts')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'My Post', content: 'Some content', tags: ['tech'], ...overrides });
  return res.body.post;
}

describe('Posts', () => {
  describe('POST /api/posts', () => {
    it('requires authentication', async () => {
      const res = await request(app).post('/api/posts').send({ title: 'x', content: 'y' });
      expect(res.status).toBe(401);
    });

    it('creates a post in draft state', async () => {
      const { token } = await registerUser();
      const res = await request(app)
        .post('/api/posts')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Hello world', content: 'My first post', tags: ['intro'] });

      expect(res.status).toBe(201);
      expect(res.body.post.state).toBe('draft');
      expect(res.body.post.like_count).toBe(0);
      expect(res.body.post.comment_count).toBe(0);
    });

    it('validates title and content', async () => {
      const { token } = await registerUser();
      const res = await request(app).post('/api/posts').set('Authorization', `Bearer ${token}`).send({});
      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/posts', () => {
    it('only returns published posts, paginated with default limit 20', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);
      await createPost(token, { title: 'Still draft' });

      const res = await request(app).get('/api/posts');

      expect(res.status).toBe(200);
      expect(res.body.posts).toHaveLength(1);
      expect(res.body.posts[0].state).toBe('published');
      expect(res.body.pagination.limit).toBe(20);
    });

    it('is accessible without authentication', async () => {
      const res = await request(app).get('/api/posts');
      expect(res.status).toBe(200);
    });

    it('supports search by title, tags and author', async () => {
      const { token } = await registerUser({ username: 'searchable', email: 's@example.com' });
      const post1 = await createPost(token, { title: 'Learning Node', tags: ['nodejs'] });
      const post2 = await createPost(token, { title: 'Cooking basics', tags: ['food'] });
      await request(app).patch(`/api/posts/${post1._id}/publish`).set('Authorization', `Bearer ${token}`);
      await request(app).patch(`/api/posts/${post2._id}/publish`).set('Authorization', `Bearer ${token}`);

      const res = await request(app).get('/api/posts').query({ search: 'node' });
      expect(res.status).toBe(200);
      expect(res.body.posts).toHaveLength(1);
      expect(res.body.posts[0].title).toBe('Learning Node');
    });

    it('supports ordering by like_count', async () => {
      const { token } = await registerUser();
      const { token: liker } = await registerUser({ username: 'liker', email: 'liker@example.com' });
      const post1 = await createPost(token, { title: 'Popular' });
      const post2 = await createPost(token, { title: 'Unpopular' });
      await request(app).patch(`/api/posts/${post1._id}/publish`).set('Authorization', `Bearer ${token}`);
      await request(app).patch(`/api/posts/${post2._id}/publish`).set('Authorization', `Bearer ${token}`);
      await request(app).post(`/api/posts/${post1._id}/like`).set('Authorization', `Bearer ${liker}`);

      const res = await request(app).get('/api/posts').query({ sort: '-like_count' });
      expect(res.body.posts[0].title).toBe('Popular');
    });
  });

  describe('GET /api/posts/:id', () => {
    it('returns a published post with author info', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);

      const res = await request(app).get(`/api/posts/${post._id}`);
      expect(res.status).toBe(200);
      expect(res.body.post.author.username).toBe('grace');
    });

    it('returns 404 for a draft post requested by a non-owner', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);

      const res = await request(app).get(`/api/posts/${post._id}`);
      expect(res.status).toBe(404);
    });

    it('allows the owner to view their own draft', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);

      const res = await request(app).get(`/api/posts/${post._id}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
    });
  });

  describe('PATCH /api/posts/:id', () => {
    it('allows the owner to edit a draft post', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);

      const res = await request(app)
        .patch(`/api/posts/${post._id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ title: 'Updated title' });

      expect(res.status).toBe(200);
      expect(res.body.post.title).toBe('Updated title');
    });

    it('allows the owner to edit a published post', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);

      const res = await request(app)
        .patch(`/api/posts/${post._id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ content: 'Updated content' });

      expect(res.status).toBe(200);
      expect(res.body.post.content).toBe('Updated content');
    });

    it('prevents non-owners from editing', async () => {
      const { token } = await registerUser();
      const { token: otherToken } = await registerUser({ username: 'other', email: 'other@example.com' });
      const post = await createPost(token);

      const res = await request(app)
        .patch(`/api/posts/${post._id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ title: 'Hijacked' });

      expect(res.status).toBe(403);
    });
  });

  describe('PATCH /api/posts/:id/publish', () => {
    it('publishes a draft post', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);

      const res = await request(app)
        .patch(`/api/posts/${post._id}/publish`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.post.state).toBe('published');
    });

    it('prevents non-owners from publishing', async () => {
      const { token } = await registerUser();
      const { token: otherToken } = await registerUser({ username: 'other2', email: 'other2@example.com' });
      const post = await createPost(token);

      const res = await request(app)
        .patch(`/api/posts/${post._id}/publish`)
        .set('Authorization', `Bearer ${otherToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('DELETE /api/posts/:id', () => {
    it('allows the owner to delete a draft or published post', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);

      const res = await request(app).delete(`/api/posts/${post._id}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);

      const getRes = await request(app).get(`/api/posts/${post._id}`).set('Authorization', `Bearer ${token}`);
      expect(getRes.status).toBe(404);
    });

    it('prevents non-owners from deleting', async () => {
      const { token } = await registerUser();
      const { token: otherToken } = await registerUser({ username: 'other3', email: 'other3@example.com' });
      const post = await createPost(token);

      const res = await request(app).delete(`/api/posts/${post._id}`).set('Authorization', `Bearer ${otherToken}`);
      expect(res.status).toBe(403);
    });
  });

  describe('GET /api/posts/me', () => {
    it('returns only the owner posts, filterable by state', async () => {
      const { token } = await registerUser();
      const draft = await createPost(token, { title: 'Draft post' });
      const toPublish = await createPost(token, { title: 'Will publish' });
      await request(app).patch(`/api/posts/${toPublish._id}/publish`).set('Authorization', `Bearer ${token}`);

      const draftRes = await request(app)
        .get('/api/posts/me')
        .query({ state: 'draft' })
        .set('Authorization', `Bearer ${token}`);
      expect(draftRes.body.posts).toHaveLength(1);
      expect(draftRes.body.posts[0].title).toBe('Draft post');

      const publishedRes = await request(app)
        .get('/api/posts/me')
        .query({ state: 'published' })
        .set('Authorization', `Bearer ${token}`);
      expect(publishedRes.body.posts).toHaveLength(1);
      expect(publishedRes.body.posts[0].title).toBe('Will publish');
    });

    it('requires authentication', async () => {
      const res = await request(app).get('/api/posts/me');
      expect(res.status).toBe(401);
    });
  });

  describe('Likes', () => {
    it('allows a user to like a published post', async () => {
      const { token } = await registerUser();
      const { token: likerToken } = await registerUser({ username: 'liker1', email: 'liker1@example.com' });
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);

      const res = await request(app).post(`/api/posts/${post._id}/like`).set('Authorization', `Bearer ${likerToken}`);
      expect(res.status).toBe(201);
      expect(res.body.like_count).toBe(1);
    });

    it('prevents liking the same post twice', async () => {
      const { token } = await registerUser();
      const { token: likerToken } = await registerUser({ username: 'liker2', email: 'liker2@example.com' });
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);

      await request(app).post(`/api/posts/${post._id}/like`).set('Authorization', `Bearer ${likerToken}`);
      const res = await request(app).post(`/api/posts/${post._id}/like`).set('Authorization', `Bearer ${likerToken}`);

      expect(res.status).toBe(409);
    });

    it('allows a user to unlike a post', async () => {
      const { token } = await registerUser();
      const { token: likerToken } = await registerUser({ username: 'liker3', email: 'liker3@example.com' });
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);

      await request(app).post(`/api/posts/${post._id}/like`).set('Authorization', `Bearer ${likerToken}`);
      const res = await request(app).delete(`/api/posts/${post._id}/like`).set('Authorization', `Bearer ${likerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.like_count).toBe(0);
    });
  });

  describe('Comments', () => {
    it('allows an authenticated user to comment on a published post', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);

      const res = await request(app)
        .post(`/api/posts/${post._id}/comments`)
        .set('Authorization', `Bearer ${token}`)
        .send({ content: 'Nice post!' });

      expect(res.status).toBe(201);
      expect(res.body.comment.content).toBe('Nice post!');
    });

    it('lists comments for a post', async () => {
      const { token } = await registerUser();
      const post = await createPost(token);
      await request(app).patch(`/api/posts/${post._id}/publish`).set('Authorization', `Bearer ${token}`);
      await request(app)
        .post(`/api/posts/${post._id}/comments`)
        .set('Authorization', `Bearer ${token}`)
        .send({ content: 'First!' });

      const res = await request(app).get(`/api/posts/${post._id}/comments`);
      expect(res.status).toBe(200);
      expect(res.body.comments).toHaveLength(1);
    });
  });
});
