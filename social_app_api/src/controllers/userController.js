const User = require('../models/User');
const Follow = require('../models/Follow');
const { getPagination, buildPaginationMeta, isValidObjectId } = require('../utils/apiFeatures');

// POST /api/users/:id/follow
async function followUser(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'User not found.' });

    if (String(id) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot follow yourself.' });
    }

    const targetUser = await User.findById(id);
    if (!targetUser) return res.status(404).json({ message: 'User not found.' });

    try {
      await Follow.create({ follower: req.user._id, following: id });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ message: 'You are already following this user.' });
      }
      throw err;
    }

    res.status(201).json({ message: `You are now following ${targetUser.username}.` });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/users/:id/follow
async function unfollowUser(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'User not found.' });

    const result = await Follow.findOneAndDelete({ follower: req.user._id, following: id });
    if (!result) {
      return res.status(404).json({ message: 'You are not following this user.' });
    }

    res.status(200).json({ message: 'Unfollowed successfully.' });
  } catch (err) {
    next(err);
  }
}

// GET /api/users/me/following (or /api/users/:id/following)
async function getFollowing(req, res, next) {
  try {
    const userId = req.params.id || req.user._id;
    if (!isValidObjectId(userId)) return res.status(404).json({ message: 'User not found.' });

    const { page, limit, skip } = getPagination(req.query, 20);
    const filter = { follower: userId };

    const [follows, total] = await Promise.all([
      Follow.find(filter)
        .populate('following', 'first_name last_name username bio')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Follow.countDocuments(filter),
    ]);

    res.status(200).json({
      users: follows.map((f) => f.following),
      pagination: buildPaginationMeta({ total, page, limit }),
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/users/me/followers (or /api/users/:id/followers)
async function getFollowers(req, res, next) {
  try {
    const userId = req.params.id || req.user._id;
    if (!isValidObjectId(userId)) return res.status(404).json({ message: 'User not found.' });

    const { page, limit, skip } = getPagination(req.query, 20);
    const filter = { following: userId };

    const [follows, total] = await Promise.all([
      Follow.find(filter)
        .populate('follower', 'first_name last_name username bio')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Follow.countDocuments(filter),
    ]);

    res.status(200).json({
      users: follows.map((f) => f.follower),
      pagination: buildPaginationMeta({ total, page, limit }),
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/users/:id - public profile
async function getUserProfile(req, res, next) {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(404).json({ message: 'User not found.' });

    const user = await User.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const [followerCount, followingCount] = await Promise.all([
      Follow.countDocuments({ following: id }),
      Follow.countDocuments({ follower: id }),
    ]);

    res.status(200).json({ user, follower_count: followerCount, following_count: followingCount });
  } catch (err) {
    next(err);
  }
}

module.exports = { followUser, unfollowUser, getFollowing, getFollowers, getUserProfile };
