process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-secret-with-more-than-thirty-two-characters';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/nexa-test';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const Category = require('../models/Category');
const Contact = require('../models/Contact');
const Design = require('../models/Design');
const SiteSettings = require('../models/SiteSettings');

const categories = [{ _id: 'category-posters', name: 'Posters', slug: 'posters', sortOrder: 0 }];
const designs = [{
  _id: '507f1f77bcf86cd799439011',
  title: 'After Hours',
  description: 'An editorial poster concept.',
  projectType: 'unclassified',
  category: { _id: 'category-posters', name: 'Posters', slug: 'posters' },
  imageUrl: 'https://res.cloudinary.com/nexa/image/upload/after-hours.jpg'
}];
let requestedDesignFilter;
let savedEnquiry;

function fakeQuery(rows) {
  return {
    populate() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean() { return Promise.resolve(rows); }
  };
}

Category.find = () => fakeQuery(categories);
Design.find = (filter) => {
  requestedDesignFilter = filter;
  return fakeQuery(filter && filter.category
    ? designs.filter((design) => design.category._id === String(filter.category))
    : designs);
};
Design.findById = () => fakeQuery(designs[0]);
SiteSettings.findOne = () => ({
  lean: async () => ({
    email: 'hello@nexa.example',
    location: 'Remote',
    instagram: 'nexa.design_studio',
    tagline: 'DREAM. DESIGN. INSPIRE.'
  })
});
Contact.create = async (enquiry) => {
  savedEnquiry = enquiry;
  return enquiry;
};

const app = require('../app');
let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('public portfolio renders content and filters by category', async () => {
  const allResponse = await fetch(baseUrl);
  const allHtml = await allResponse.text();
  assert.equal(allResponse.status, 200);
  assert.match(allHtml, /After Hours/);
  assert.match(allHtml, /dezelio-lockup\.png/);
  assert.match(allHtml, /CREATE<br>BEYOND <span>LIMITS\.<\/span>/);
  assert.match(allHtml, /Brand Identity Design/);
  const logo = await fetch(`${baseUrl}/images/dezelio-lockup.png`);
  assert.equal(logo.status, 200);
  assert.match(logo.headers.get('content-type'), /image\/png/);

  const filteredResponse = await fetch(`${baseUrl}/?category=posters`);
  assert.equal(filteredResponse.status, 200);
  assert.deepEqual(requestedDesignFilter, { category: 'category-posters' });
});

test('services, filtered portfolio, project detail, sitemap, and robots routes are public', async () => {
  const about = await fetch(`${baseUrl}/about`);
  assert.equal(about.status, 200);
  assert.match(await about.text(), /Our mission/);

  const services = await fetch(`${baseUrl}/services`);
  assert.equal(services.status, 200);
  assert.match(await services.text(), /Digital Creative Solutions/);

  const portfolio = await fetch(`${baseUrl}/portfolio?category=posters`);
  const portfolioHtml = await portfolio.text();
  assert.equal(portfolio.status, 200);
  assert.match(portfolioHtml, /After Hours/);
  assert.match(portfolioHtml, /rel="canonical"/);

  const project = await fetch(`${baseUrl}/work/507f1f77bcf86cd799439011`);
  const projectHtml = await project.text();
  assert.equal(project.status, 200);
  assert.match(projectHtml, /After Hours/);
  assert.doesNotMatch(projectHtml, /Concept Project/);

  designs[0].projectType = 'concept';
  const conceptPortfolio = await fetch(`${baseUrl}/portfolio`);
  assert.match(await conceptPortfolio.text(), /Concept Project/);
  const conceptProject = await fetch(`${baseUrl}/work/507f1f77bcf86cd799439011`);
  assert.match(await conceptProject.text(), /CONCEPT PROJECT/);
  designs[0].projectType = 'unclassified';

  const missingProject = await fetch(`${baseUrl}/work/not-an-object-id`);
  assert.equal(missingProject.status, 404);

  const contact = await fetch(`${baseUrl}/contact`);
  assert.equal(contact.status, 200);
  assert.match(await contact.text(), /name="subject"/);

  const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /application\/xml/);
  assert.match(await sitemap.text(), /\/work\/507f1f77bcf86cd799439011/);

  const robots = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Disallow: \/admin/);
});

test('admin login renders while dashboard access redirects to sign-in', async () => {
  const loginResponse = await fetch(`${baseUrl}/admin/login`);
  const loginHtml = await loginResponse.text();
  assert.equal(loginResponse.status, 200);
  assert.match(loginHtml, /name="robots" content="noindex, nofollow"/);
  assert.match(loginHtml, /Username or email/);
  assert.match(loginHtml, /dezelio-primary\.png/);

  const dashboardResponse = await fetch(`${baseUrl}/admin`, { redirect: 'manual' });
  assert.equal(dashboardResponse.status, 302);
  assert.equal(dashboardResponse.headers.get('location'), '/admin/login');
});

test('contact enquiry requires CSRF and saves valid submissions', async () => {
  const formResponse = await fetch(`${baseUrl}/contact`);
  const formHtml = await formResponse.text();
  const sessionCookie = formResponse.headers.get('set-cookie').split(';')[0];
  const tokenMatch = formHtml.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(tokenMatch);

  const invalidResponse = await fetch(`${baseUrl}/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: sessionCookie },
    body: new URLSearchParams({
      name: 'Sam Example',
      email: 'sam@example.com',
      subject: 'Identity design',
      service: 'Brand Identity Design',
      message: 'A project message with enough detail.'
    })
  });
  assert.equal(invalidResponse.status, 403);

  const invalidSubjectResponse = await fetch(`${baseUrl}/contact`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      cookie: sessionCookie,
      referer: `${baseUrl}/contact`
    },
    body: new URLSearchParams({
      _csrf: tokenMatch[1],
      name: 'Sam Example',
      email: 'sam@example.com',
      subject: 'x',
      service: 'Brand Identity Design',
      message: 'A project message with enough detail.'
    }),
    redirect: 'manual'
  });
  assert.equal(invalidSubjectResponse.status, 302);
  assert.equal(new URL(invalidSubjectResponse.headers.get('location'), baseUrl).pathname, '/contact');

  const submitResponse = await fetch(`${baseUrl}/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: sessionCookie },
    body: new URLSearchParams({
      _csrf: tokenMatch[1],
      name: 'Sam Example',
      email: 'sam@example.com',
      subject: 'Identity design',
      service: 'Brand Identity Design',
      message: 'A project message with enough detail.'
    }),
    redirect: 'manual'
  });
  assert.equal(submitResponse.status, 302);
  assert.equal(submitResponse.headers.get('location'), '/contact');
  assert.equal(savedEnquiry.email, 'sam@example.com');
  assert.equal(savedEnquiry.subject, 'Identity design');
});
