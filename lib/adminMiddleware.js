const express = require("express");
const { isAllowedOrigin } = require("./requestsRoute");

function applyAdminRouteSecurity({ isProd = false } = {}) {
  const jsonParser = express.json({ limit: "20kb" });
  return [
    jsonParser,
    (req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      if (req.method !== "GET" && req.method !== "HEAD") {
        const origin = req.get("origin");
        if (!isAllowedOrigin(origin, isProd)) {
          return res.status(403).json({
            error: { code: "FORBIDDEN_ORIGIN", message: "Request origin is not allowed." },
          });
        }
        if (!req.is("application/json")) {
          return res.status(415).json({
            error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Content-Type must be application/json." },
          });
        }
      }
      return next();
    },
  ];
}

module.exports = {
  applyAdminRouteSecurity,
};
