const express = require('express');
const { body } = require('express-validator');
const {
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
} = require('../controllers/postController');
const { requireAuth, attachUserIfPresent } = require('../middleware/auth');

const router = express.Router();

const postValidation = [
  body('title').trim().notEmpty().withMessage('title is required'),
  body('content').trim().notEmpty().withMessage('content is required'),
  body('tags').optional().isArray().withMessage('tags must be an array of strings'),
];

const postUpdateValidation = [
  body('title').optional().trim().notEmpty().withMessage('title cannot be empty'),
  body('content').optional().trim().notEmpty().withMessage('content cannot be empty'),
  body('tags').optional().isArray().withMessage('tags must be an array of strings'),
];

// Public/optional-auth routes
router.get('/', attachUserIfPresent, listPublishedPosts);
router.get('/me', requireAuth, getMyPosts);
router.get('/:id', attachUserIfPresent, getPost);
router.get('/:id/comments', listComments);

// Auth-required routes
router.post('/', requireAuth, postValidation, createPost);
router.patch('/:id', requireAuth, postUpdateValidation, updatePost);
router.patch('/:id/publish', requireAuth, publishPost);
router.delete('/:id', requireAuth, deletePost);
router.post('/:id/like', requireAuth, likePost);
router.delete('/:id/like', requireAuth, unlikePost);
router.post(
  '/:id/comments',
  requireAuth,
  [body('content').trim().notEmpty().withMessage('content is required')],
  addComment
);

module.exports = router;
