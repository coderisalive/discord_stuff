const { ValidationError } = require('../../domain/errors');

const validate = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    return next(
      new ValidationError(
        'Invalid request data',
        result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      ),
    );
  }

  req.validated = { ...(req.validated || {}), [source]: result.data };
  if (source === 'query' || source === 'params') {
    Object.defineProperty(req, source, {
      value: result.data,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  } else {
    req[source] = result.data;
  }
  return next();
};

module.exports = { validate };
