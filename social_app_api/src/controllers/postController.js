const { validationResult } = require('express-validator');
const Post = require('../models/Post');
const User = require('../models/User');
const Like = require('../models/Like');
const Comment = require('../models/Comment');
const { getPagination, getSort, buildPaginationMeta, isValidObjectId } = require('../utils/apiFeatures');

async function buildSearchFilter(search) {
  if (!search) return {};
  const regex = new RegExp(search, 'i');
  const matchingUsers = await User.find({
    $or: [{ username: regex }, { first_name: regex }, { last_name: regex }],
  }).select('_id');
  const authorIds = matchingUsers.map((u) => u._id);

  return {
    $or: [{ title: regex }, { tags: regex }, { author: { $in: authorIds } }],
  };
}

async function withLikedByMe(posts, userId) {
  if (!userId) return posts.map((p) => ({ ...p.toObject(), liked_by_me: false }));
  const postIds = posts.map((p) => p._id);
  const likes = await Like.find({ user: userId, post: { $in: postIds } }).select('post');
  const likedSet = new Set(likes.map((l) => String(l.post)));
  return posts.map((p) => ({ ...p.toObject(), liked_by_me: likedSet.has(String(p._id)) }));
}

// GET /api/posts - public, published only, paginated, searchable, orderable
async function listPublishedPosts(req, res, next) {
  try {
    const { page, limit, skip } = getPagination(req.query, 20);
    const sort = getSort(req.query.sort);
    const searchFilter = await buildSearchFilter(req.query.search);

    const filter = { state: 'published', ...searchFilter };

    const [posts, total] = await Promise.all([
      Post.find(filter).populate('author', 'first_name last_name username').sort(sort).skip(skip).limit(limit),
      Post.countDocuments(filter),
    ]);

    const postsWithLikeState = await withLikedByMe(posts, req.user && req.user._id);

    res.status(200).json({ posts: postsWithLikeState, pagination: buildPaginationMeta({ total, page, limit }) });
  } catch (err) {
    next(err);
  }
}

// GET /api/posts/:id - public if published; owner can view own draft
async function getPost(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'Post not found.' });

    const post = await Post.findById(id).populate('author', 'first_name last_name username email bio');
    if (!post) return res.status(404).json({ message: 'Post not found.' });

    const isOwner = req.user && String(post.author._id) === String(req.user._id);
    if (post.state !== 'published' && !isOwner) {
      return res.status(404).json({ message: 'Post not found.' });
    }

    let liked_by_me = false;
    if (req.user) {
      liked_by_me = Boolean(await Like.exists({ post: post._id, user: req.user._id }));
    }

    res.status(200).json({ post: { ...post.toObject(), liked_by_me } });
  } catch (err) {
    next(err);
  }
}

// POST /api/posts - auth required, always created as draft
async function createPost(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const { title, content, tags } = req.body;
    const post = await Post.create({
      title,
      content,
      tags: Array.isArray(tags) ? tags : [],
      author: req.user._id,
      state: 'draft',
    });

    const populated = await post.populate('author', 'first_name last_name username');
    res.status(201).json({ post: populated });
  } catch (err) {
    next(err);
  }
}

async function findOwnedPost(req, res) {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    res.status(404).json({ message: 'Post not found.' });
    return null;
  }
  const post = await Post.findById(id);
  if (!post) {
    res.status(404).json({ message: 'Post not found.' });
    return null;
  }
  if (String(post.author) !== String(req.user._id)) {
    res.status(403).json({ message: 'You do not have permission to modify this post.' });
    return null;
  }
  return post;
}

// PATCH /api/posts/:id - owner only, edit title/content/tags in draft or published
async function updatePost(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const post = await findOwnedPost(req, res);
    if (!post) return;

    const { title, content, tags } = req.body;
    if (title !== undefined) post.title = title;
    if (content !== undefined) post.content = content;
    if (tags !== undefined) post.tags = tags;

    await post.save();
    const populated = await post.populate('author', 'first_name last_name username');
    res.status(200).json({ post: populated });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/posts/:id/publish - owner only, move draft -> published
async function publishPost(req, res, next) {
  try {
    const post = await findOwnedPost(req, res);
    if (!post) return;

    post.state = 'published';
    await post.save();
    const populated = await post.populate('author', 'first_name last_name username');
    res.status(200).json({ post: populated });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/posts/:id - owner only
async function deletePost(req, res, next) {
  try {
    const post = await findOwnedPost(req, res);
    if (!post) return;

    await Promise.all([
      post.deleteOne(),
      Like.deleteMany({ post: post._id }),
      Comment.deleteMany({ post: post._id }),
    ]);

    res.status(200).json({ message: 'Post deleted successfully.' });
  } catch (err) {
    next(err);
  }
}

// GET /api/posts/me - owner's own posts, paginated, filterable by state
async function getMyPosts(req, res, next) {
  try {
    const { page, limit, skip } = getPagination(req.query, 20);
    const sort = getSort(req.query.sort);

    const filter = { author: req.user._id };
    if (req.query.state && ['draft', 'published'].includes(req.query.state)) {
      filter.state = req.query.state;
    }

    const [posts, total] = await Promise.all([
      Post.find(filter).populate('author', 'first_name last_name username').sort(sort).skip(skip).limit(limit),
      Post.countDocuments(filter),
    ]);

    const postsWithLikeState = await withLikedByMe(posts, req.user._id);

    res.status(200).json({ posts: postsWithLikeState, pagination: buildPaginationMeta({ total, page, limit }) });
  } catch (err) {
    next(err);
  }
}

// POST /api/posts/:id/like
async function likePost(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'Post not found.' });

    const post = await Post.findById(id);
    if (!post || post.state !== 'published') {
      return res.status(404).json({ message: 'Post not found.' });
    }

    try {
      await Like.create({ post: id, user: req.user._id });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ message: 'You have already liked this post.' });
      }
      throw err;
    }

    post.like_count += 1;
    await post.save();

    res.status(201).json({ message: 'Post liked.', like_count: post.like_count });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/posts/:id/like
async function unlikePost(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'Post not found.' });

    const like = await Like.findOneAndDelete({ post: id, user: req.user._id });
    if (!like) {
      return res.status(404).json({ message: 'You have not liked this post.' });
    }

    const post = await Post.findById(id);
    if (post && post.like_count > 0) {
      post.like_count -= 1;
      await post.save();
    }

    res.status(200).json({ message: 'Post unliked.', like_count: post ? post.like_count : 0 });
  } catch (err) {
    next(err);
  }
}

// POST /api/posts/:id/comments - auth required
async function addComment(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'Post not found.' });

    const post = await Post.findById(id);
    if (!post || post.state !== 'published') {
      return res.status(404).json({ message: 'Post not found.' });
    }

    const comment = await Comment.create({
      post: id,
      author: req.user._id,
      content: req.body.content,
    });

    post.comment_count += 1;
    await post.save();

    const populated = await comment.populate('author', 'first_name last_name username');
    res.status(201).json({ comment: populated });
  } catch (err) {
    next(err);
  }
}

// GET /api/posts/:id/comments - public
async function listComments(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'Post not found.' });

    const { page, limit, skip } = getPagination(req.query, 20);
    const filter = { post: id };

    const [comments, total] = await Promise.all([
      Comment.find(filter)
        .populate('author', 'first_name last_name username')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Comment.countDocuments(filter),
    ]);

    res.status(200).json({ comments, pagination: buildPaginationMeta({ total, page, limit }) });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listPublishedPosts,
  getPost,
  createPost,
  updatePost,
  publishPost,
  deletePost,
  getMyPosts,
  likePost,
  unlikePost,
  addComment,
  listComments,
};
