process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-secret-with-more-than-thirty-two-characters';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/nexa-test';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../app');

test('Express renders an HBS page and its registered partials', async () => {
  const html = await new Promise((resolve, reject) => {
    app.render('404', { title: 'Template engine test' }, (error, output) => {
      if (error) return reject(error);
      return resolve(output);
    });
  });

  assert.match(html, /<title>Template engine test<\/title>/);
  assert.match(html, /DEZELIO/);
  assert.match(html, /Back to the studio/);
});
