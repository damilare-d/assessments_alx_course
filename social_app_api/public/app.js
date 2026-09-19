(() => {
  const API = '/api';
  const state = {
    token: localStorage.getItem('token') || null,
    user: JSON.parse(localStorage.getItem('user') || 'null'),
    view: 'feed',
    feed: { page: 1, search: '', sort: '-createdAt', posts: [], pagination: null },
    myPosts: { page: 1, state: '', posts: [], pagination: null },
    profile: { user: null, posts: [], isFollowing: null },
  };

  const app = document.getElementById('app');
  const authArea = document.getElementById('authArea');
  const tabsEl = document.getElementById('tabs');

  function toast(msg, isError = false) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'toast' + (isError ? ' error' : '');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 2500);
  }

  async function api(path, { method = 'GET', body, auth = false } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;
    const slowTimer = setTimeout(() => toast('Server is waking up, this can take up to a minute...'), 5000);
    try {
      const res = await fetch(API + path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Something went wrong');
      return data;
    } finally {
      clearTimeout(slowTimer);
    }
  }

  function saveSession(token, user) {
    state.token = token;
    state.user = user;
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
  }

  function clearSession() {
    state.token = null;
    state.user = null;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  }

  function esc(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  async function withBusy(btn, fn, busyLabel) {
    if (!btn || btn.disabled) return;
    const original = btn.textContent;
    btn.classList.add('busy');
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    if (busyLabel) btn.textContent = busyLabel;
    try {
      return await fn();
    } finally {
      btn.classList.remove('busy');
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      if (busyLabel) btn.textContent = original;
    }
  }

  function timeAgo(dateStr) {
    const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  // ---------- Auth ----------
  function renderAuthArea() {
    if (state.user) {
      authArea.innerHTML = `
        <span class="user-handle">@${esc(state.user.username)}</span>
        <button class="btn secondary small" id="logoutBtn">Log out</button>
      `;
      document.getElementById('logoutBtn').onclick = () => {
        clearSession();
        setView('feed');
      };
    } else {
      authArea.innerHTML = `<button class="btn small" id="loginBtn">Sign in</button>`;
      document.getElementById('loginBtn').onclick = () => setView('auth');
    }
    document.querySelectorAll('.auth-only').forEach((el) => {
      el.classList.toggle('hidden', !state.user);
    });
  }

  function renderAuthView() {
    app.innerHTML = `
      <div class="auth-form card">
        <h2 id="authTitle">Sign in</h2>
        <form id="authForm">
          <div id="signupFields" class="hidden">
            <div class="field"><label>First name</label><input name="first_name" /></div>
            <div class="field"><label>Last name</label><input name="last_name" /></div>
            <div class="field"><label>Username</label><input name="username" /></div>
          </div>
          <div class="field"><label>Email</label><input name="email" type="email" required /></div>
          <div class="field"><label>Password</label><input name="password" type="password" required /></div>
          <button class="btn" type="submit" style="width:100%">Sign in</button>
        </form>
        <p style="margin-top:14px;font-size:13px;color:var(--muted)">
          <span id="authSwitchLabel">Don't have an account?</span>
          <button class="link-btn" id="authSwitch">Sign up</button>
        </p>
      </div>
    `;

    let mode = 'signin';
    const form = document.getElementById('authForm');
    const signupFields = document.getElementById('signupFields');
    const title = document.getElementById('authTitle');
    const switchLabel = document.getElementById('authSwitchLabel');
    const switchBtn = document.getElementById('authSwitch');

    switchBtn.onclick = () => {
      mode = mode === 'signin' ? 'signup' : 'signin';
      signupFields.classList.toggle('hidden', mode !== 'signup');
      title.textContent = mode === 'signin' ? 'Sign in' : 'Create account';
      switchLabel.textContent = mode === 'signin' ? "Don't have an account?" : 'Already have an account?';
      switchBtn.textContent = mode === 'signin' ? 'Sign up' : 'Sign in';
      form.querySelector('button[type=submit]').textContent = mode === 'signin' ? 'Sign in' : 'Create account';
    };

    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const payload = Object.fromEntries(fd.entries());
      const submitBtn = form.querySelector('button[type=submit]');
      await withBusy(
        submitBtn,
        async () => {
          try {
            const data =
              mode === 'signin'
                ? await api('/auth/signin', { method: 'POST', body: { email: payload.email, password: payload.password } })
                : await api('/auth/signup', { method: 'POST', body: payload });
            saveSession(data.token, data.user);
            toast(mode === 'signin' ? 'Welcome back!' : 'Account created!');
            setView('feed');
          } catch (err) {
            toast(err.message, true);
          }
        },
        mode === 'signin' ? 'Signing in...' : 'Creating account...'
      );
    };
  }

  // ---------- Feed ----------
  async function loadFeed() {
    const { page, search, sort } = state.feed;
    const query = new URLSearchParams({ page, sort });
    if (search) query.set('search', search);
    const data = await api(`/posts?${query.toString()}`);
    state.feed.posts = data.posts;
    state.feed.pagination = data.pagination;
  }

  function postCard(post, { showEditControls = false } = {}) {
    const author = post.author || {};
    const isOwner = state.user && author._id === state.user._id;
    return `
      <div class="card" data-post-id="${post._id}">
        <div class="post-meta">
          <span class="state-pill ${post.state}">${post.state}</span>
          &nbsp;by <a href="#" class="author-link" data-author-id="${author._id || ''}">@${esc(author.username || 'unknown')}</a>
          &middot; ${timeAgo(post.createdAt)}
        </div>
        <h3 class="post-title">${esc(post.title)}</h3>
        <div class="post-content">${esc(post.content)}</div>
        <div class="post-tags">${(post.tags || []).map((t) => `<span class="pill">#${esc(t)}</span>`).join('')}</div>
        <div class="post-actions">
          <button class="btn small ${post.liked_by_me ? '' : 'secondary'} like-btn" data-post-id="${post._id}" data-liked="${!!post.liked_by_me}">♥ ${post.like_count || 0}</button>
          <span style="color:var(--muted);font-size:13px">💬 ${post.comment_count || 0}</span>
          ${
            (showEditControls || isOwner)
              ? `
                ${post.state === 'draft' ? `<button class="btn small secondary publish-btn" data-post-id="${post._id}">Publish</button>` : ''}
                <button class="btn small secondary edit-btn" data-post-id="${post._id}">Edit</button>
                <button class="btn small danger delete-btn" data-post-id="${post._id}">Delete</button>
              `
              : ''
          }
        </div>
      </div>
    `;
  }

  function paginationControls(pagination) {
    if (!pagination) return '';
    return `
      <div class="pagination">
        <button class="btn secondary small" id="prevPage" ${!pagination.has_prev_page ? 'disabled' : ''}>Prev</button>
        <span style="font-size:13px;color:var(--muted)">Page ${pagination.page} of ${pagination.total_pages} (${pagination.total} total)</span>
        <button class="btn secondary small" id="nextPage" ${!pagination.has_next_page ? 'disabled' : ''}>Next</button>
      </div>
    `;
  }

  async function renderFeedView() {
    app.innerHTML = `<div class="loading">Loading...</div>`;
    try {
      await loadFeed();
    } catch (err) {
      app.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
      return;
    }
    const { posts, pagination, search, sort } = state.feed;
    app.innerHTML = `
      <div class="toolbar">
        <input id="searchInput" placeholder="Search by title, tag or author" value="${esc(search)}" />
        <select id="sortSelect">
          <option value="-createdAt" ${sort === '-createdAt' ? 'selected' : ''}>Newest</option>
          <option value="createdAt" ${sort === 'createdAt' ? 'selected' : ''}>Oldest</option>
          <option value="-like_count" ${sort === '-like_count' ? 'selected' : ''}>Most liked</option>
          <option value="-comment_count" ${sort === '-comment_count' ? 'selected' : ''}>Most commented</option>
        </select>
      </div>
      ${posts.length ? posts.map((p) => postCard(p)).join('') : '<div class="empty">No published posts yet.</div>'}
      ${paginationControls(pagination)}
    `;

    document.getElementById('searchInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        state.feed.search = e.target.value;
        state.feed.page = 1;
        renderFeedView();
      }
    });
    document.getElementById('sortSelect').addEventListener('change', (e) => {
      state.feed.sort = e.target.value;
      renderFeedView();
    });
    bindPaginationEvents(state.feed, renderFeedView);
    bindPostCardEvents(renderFeedView);
  }

  function bindPaginationEvents(scopeState, rerender) {
    const prev = document.getElementById('prevPage');
    const next = document.getElementById('nextPage');
    if (prev) prev.onclick = () => { scopeState.page = Math.max(1, scopeState.page - 1); rerender(); };
    if (next) next.onclick = () => { scopeState.page += 1; rerender(); };
  }

  function bindPostCardEvents(rerender) {
    document.querySelectorAll('.like-btn').forEach((btn) => {
      btn.onclick = async () => {
        if (!state.user) return setView('auth');
        const id = btn.dataset.postId;
        const isLiked = btn.dataset.liked === 'true';
        await withBusy(btn, async () => {
          try {
            await api(`/posts/${id}/like`, { method: isLiked ? 'DELETE' : 'POST', auth: true });
          } catch (err) {
            toast(err.message, true);
          }
          await rerender();
        });
      };
    });

    document.querySelectorAll('.publish-btn').forEach((btn) => {
      btn.onclick = () =>
        withBusy(
          btn,
          async () => {
            try {
              await api(`/posts/${btn.dataset.postId}/publish`, { method: 'PATCH', auth: true });
              toast('Post published');
              await rerender();
            } catch (err) {
              toast(err.message, true);
            }
          },
          'Publishing...'
        );
    });

    document.querySelectorAll('.delete-btn').forEach((btn) => {
      btn.onclick = () => {
        if (!confirm('Delete this post?')) return;
        return withBusy(
          btn,
          async () => {
            try {
              await api(`/posts/${btn.dataset.postId}`, { method: 'DELETE', auth: true });
              toast('Post deleted');
              await rerender();
            } catch (err) {
              toast(err.message, true);
            }
          },
          'Deleting...'
        );
      };
    });

    document.querySelectorAll('.edit-btn').forEach((btn) => {
      btn.onclick = () => withBusy(btn, () => openEditModal(btn.dataset.postId, rerender), 'Saving...');
    });

    document.querySelectorAll('.author-link').forEach((link) => {
      link.onclick = (e) => {
        e.preventDefault();
        const id = link.dataset.authorId;
        if (id) setView('profile', { userId: id });
      };
    });
  }

  async function openEditModal(postId, rerender) {
    const post = [...state.feed.posts, ...state.myPosts.posts].find((p) => p._id === postId);
    if (!post) return;
    const title = prompt('Edit title', post.title);
    if (title === null) return;
    const content = prompt('Edit content', post.content);
    if (content === null) return;
    try {
      await api(`/posts/${postId}`, { method: 'PATCH', auth: true, body: { title, content } });
      toast('Post updated');
      await rerender();
    } catch (err) {
      toast(err.message, true);
    }
  }

  // ---------- My Posts ----------
  async function loadMyPosts() {
    const { page, state: filterState } = state.myPosts;
    const query = new URLSearchParams({ page });
    if (filterState) query.set('state', filterState);
    const data = await api(`/posts/me?${query.toString()}`, { auth: true });
    state.myPosts.posts = data.posts;
    state.myPosts.pagination = data.pagination;
  }

  async function renderMyPostsView() {
    app.innerHTML = `<div class="loading">Loading...</div>`;
    try {
      await loadMyPosts();
    } catch (err) {
      app.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
      return;
    }
    const { posts, pagination, state: filterState } = state.myPosts;
    app.innerHTML = `
      <div class="card">
        <h3 style="margin-top:0">Create a post</h3>
        <form id="createPostForm">
          <div class="field"><label>Title</label><input name="title" required /></div>
          <div class="field"><label>Content</label><textarea name="content" rows="3" required></textarea></div>
          <div class="field"><label>Tags (comma separated)</label><input name="tags" placeholder="tech, life" /></div>
          <label style="display:flex;align-items:center;gap:8px;margin-bottom:12px;font-size:14px;cursor:pointer">
            <input type="checkbox" name="publish_now" style="width:auto" /> Publish immediately
          </label>
          <button class="btn" type="submit" id="createPostBtn">Save as draft</button>
        </form>
      </div>
      <div class="toolbar">
        <select id="stateFilter">
          <option value="" ${filterState === '' ? 'selected' : ''}>All states</option>
          <option value="draft" ${filterState === 'draft' ? 'selected' : ''}>Draft</option>
          <option value="published" ${filterState === 'published' ? 'selected' : ''}>Published</option>
        </select>
      </div>
      ${posts.length ? posts.map((p) => postCard(p, { showEditControls: true })).join('') : '<div class="empty">No posts yet.</div>'}
      ${paginationControls(pagination)}
    `;

    document.getElementById('createPostForm').onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const tags = (fd.get('tags') || '').split(',').map((t) => t.trim()).filter(Boolean);
      const publishNow = fd.get('publish_now') === 'on';
      await withBusy(
        e.target.querySelector('button[type=submit]'),
        async () => {
          try {
            const created = await api('/posts', { method: 'POST', auth: true, body: { title: fd.get('title'), content: fd.get('content'), tags } });
            if (publishNow) {
              await api(`/posts/${created.post._id}/publish`, { method: 'PATCH', auth: true });
            }
            toast(publishNow ? 'Post published' : 'Draft created');
            state.myPosts.page = 1;
            await renderMyPostsView();
          } catch (err) {
            toast(err.message, true);
          }
        },
        publishNow ? 'Publishing...' : 'Saving...'
      );
    };

    const publishCheckbox = document.querySelector('#createPostForm input[name=publish_now]');
    const createBtn = document.getElementById('createPostBtn');
    publishCheckbox.onchange = () => {
      createBtn.textContent = publishCheckbox.checked ? 'Publish' : 'Save as draft';
    };

    document.getElementById('stateFilter').onchange = (e) => {
      state.myPosts.state = e.target.value;
      state.myPosts.page = 1;
      renderMyPostsView();
    };

    bindPaginationEvents(state.myPosts, renderMyPostsView);
    bindPostCardEvents(renderMyPostsView);
  }

  // ---------- Profile / People ----------
  async function renderProfileView(userId) {
    app.innerHTML = `<div class="loading">Loading...</div>`;
    try {
      const profileData = await api(`/users/${userId}`);
      const user = profileData.user;

      const [postsData, followingData] = await Promise.all([
        api(`/posts?search=${encodeURIComponent(user.username)}&limit=50`),
        state.user ? api('/users/me/following?limit=100', { auth: true }) : Promise.resolve({ users: [] }),
      ]);
      const authorPosts = postsData.posts.filter((p) => p.author && p.author._id === userId);
      const isFollowing = followingData.users.some((u) => u._id === userId);
      const isSelf = state.user && state.user._id === userId;

      app.innerHTML = `
        <div class="card">
          <h2 style="margin:0 0 4px">${esc(user.first_name)} ${esc(user.last_name)}</h2>
          <div class="post-meta">@${esc(user.username)}</div>
          ${user.bio ? `<p>${esc(user.bio)}</p>` : ''}
          <div style="display:flex;gap:20px;margin:12px 0;font-size:14px">
            <span><strong>${profileData.follower_count}</strong> followers</span>
            <span><strong>${profileData.following_count}</strong> following</span>
          </div>
          ${
            !isSelf && state.user
              ? `<button class="btn ${isFollowing ? 'secondary' : ''}" id="followBtn">${isFollowing ? 'Unfollow' : 'Follow'}</button>`
              : ''
          }
        </div>
        <h3>Posts</h3>
        ${authorPosts.length ? authorPosts.map((p) => postCard(p)).join('') : '<div class="empty">No published posts yet.</div>'}
      `;
      bindPostCardEvents(() => renderProfileView(userId));

      const btn = document.getElementById('followBtn');
      if (btn) {
        btn.onclick = () =>
          withBusy(
            btn,
            async () => {
              try {
                if (isFollowing) {
                  await api(`/users/${userId}/follow`, { method: 'DELETE', auth: true });
                  toast('Unfollowed');
                } else {
                  await api(`/users/${userId}/follow`, { method: 'POST', auth: true });
                  toast('Following');
                }
                await renderProfileView(userId);
              } catch (err) {
                toast(err.message, true);
              }
            },
            isFollowing ? 'Unfollowing...' : 'Following...'
          );
      }
    } catch (err) {
      app.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    }
  }

  async function renderPeopleView() {
    app.innerHTML = `<div class="loading">Loading...</div>`;
    try {
      const [followingData, followersData] = await Promise.all([
        api('/users/me/following?limit=50', { auth: true }),
        api('/users/me/followers?limit=50', { auth: true }),
      ]);
      const renderList = (users, emptyMsg) =>
        users.length
          ? users
              .map(
                (u) => `
              <div class="user-row">
                <div>
                  <div class="user-name">${esc(u.first_name)} ${esc(u.last_name)}</div>
                  <div class="user-handle">@${esc(u.username)}</div>
                </div>
                <button class="btn small secondary view-profile-btn" data-user-id="${u._id}">View</button>
              </div>`
              )
              .join('')
          : `<div class="empty">${emptyMsg}</div>`;

      app.innerHTML = `
        <div class="card">
          <h3 style="margin-top:0">Following (${followingData.pagination.total})</h3>
          ${renderList(followingData.users, "You aren't following anyone yet. Find people from the Feed.")}
        </div>
        <div class="card">
          <h3 style="margin-top:0">Followers (${followersData.pagination.total})</h3>
          ${renderList(followersData.users, 'No followers yet.')}
        </div>
      `;
      document.querySelectorAll('.view-profile-btn').forEach((btn) => {
        btn.onclick = () => setView('profile', { userId: btn.dataset.userId });
      });
    } catch (err) {
      app.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    }
  }

  // ---------- Router ----------
  function setView(view, params = {}) {
    state.view = view;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
    renderAuthArea();

    if (view === 'auth') return renderAuthView();
    if (view === 'feed') return renderFeedView();
    if (view === 'my-posts') {
      if (!state.user) return setView('auth');
      return renderMyPostsView();
    }
    if (view === 'people') {
      if (!state.user) return setView('auth');
      return renderPeopleView();
    }
    if (view === 'profile') return renderProfileView(params.userId);
  }

  tabsEl.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => setView(tab.dataset.view));
  });

  renderAuthArea();
  setView('feed');
})();
