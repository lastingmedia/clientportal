const APP = process.env.APP_DIR || process.cwd();
const S3rver = require(require("node:module").createRequire(APP + "/").resolve("s3rver"));
new S3rver({ port: 4569, address: "127.0.0.1", silent: true, directory: process.argv[2], configureBuckets: [{ name: "review-test", configs: [] }] })
  .run().then(() => console.log("s3 up")).catch((e) => { console.log("s3 failed", e.message); process.exit(1); });
