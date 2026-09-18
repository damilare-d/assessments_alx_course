const mongoose = require('mongoose');

function getPagination(query, defaultLimit = 20, maxLimit = 100) {
  let page = parseInt(query.page, 10);
  let limit = parseInt(query.limit, 10);
  page = Number.isInteger(page) && page > 0 ? page : 1;
  limit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, maxLimit) : defaultLimit;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

const ALLOWED_SORT_FIELDS = ['like_count', 'comment_count', 'timestamp', 'createdAt'];

function getSort(sortParam, defaultSort = { createdAt: -1 }) {
  if (!sortParam) return defaultSort;

  const sort = {};
  const fields = String(sortParam).split(',');
  for (const raw of fields) {
    const field = raw.trim();
    if (!field) continue;
    const direction = field.startsWith('-') ? -1 : 1;
    let name = field.startsWith('-') ? field.slice(1) : field;
    if (name === 'timestamp') name = 'createdAt';
    if (!ALLOWED_SORT_FIELDS.includes(name === 'createdAt' ? 'timestamp' : name) && name !== 'createdAt') {
      continue;
    }
    sort[name] = direction;
  }
  return Object.keys(sort).length ? sort : defaultSort;
}

function buildPaginationMeta({ total, page, limit }) {
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  return {
    total,
    page,
    limit,
    total_pages: totalPages,
    has_next_page: page < totalPages,
    has_prev_page: page > 1,
  };
}

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

module.exports = { getPagination, getSort, buildPaginationMeta, isValidObjectId };
