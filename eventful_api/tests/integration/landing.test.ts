import { api } from '../helpers';

describe('Landing page', () => {
  it('serves the landing page with the reviewer walkthrough at /', async () => {
    const res = await api().get('/').expect(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toContain('id="walkthrough"');
    expect(res.text).toContain('<script src="/landing.js"></script>');
    await api().get('/landing.js').expect(200);
    await api().get('/landing.css').expect(200);
  });

  it('keeps a machine-readable index at /api', async () => {
    const res = await api().get('/api').expect(200);
    expect(res.body).toMatchObject({ docs: '/api/docs', scanner: '/scanner' });
  });
});
