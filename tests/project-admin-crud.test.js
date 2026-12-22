process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'project-crud-test-session-secret-with-more-than-thirty-two-characters';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/dezelio-crud-test';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const Admin = require('../models/Admin');
const Category = require('../models/Category');
const Design = require('../models/Design');
const SiteSettings = require('../models/SiteSettings');
const cloudinary = require('../config/cloudinary');

const projectId = '507f1f77bcf86cd799439011';
const categoryId = '507f1f77bcf86cd799439012';
const category = { _id: categoryId, name: 'Brand Identity', slug: 'brand-identity' };
const projects = [];
const deletedImages = [];
let uploadNumber = 0;

function query(value) {
  return {
    populate() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean: async () => value,
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); }
  };
}

test('authenticated admins can upload, edit, classify, and delete projects', async () => {
  const password = 'Test-only admin password 42!';
  const admin = {
    _id: { toString: () => '507f1f77bcf86cd799439013' },
    username: 'studio-admin',
    passwordHash: await bcrypt.hash(password, 4)
  };

  Admin.findOne = () => ({ select: async () => admin });
  Category.find = () => query([category]);
  Category.exists = async ({ _id }) => _id === categoryId;
  SiteSettings.findOne = () => query({ key: 'primary', tagline: 'CREATE BEYOND LIMITS.' });
  Design.find = () => query(projects);
  Design.findById = (id) => query(projects.find((project) => project._id === String(id)) || null);
  Design.findByIdAndDelete = async (id) => {
    const index = projects.findIndex((project) => project._id === String(id));
    return index < 0 ? null : projects.splice(index, 1)[0];
  };
  Design.create = async (data) => {
    const project = {
      _id: projectId,
      id: projectId,
      ...data,
      async save() { return this; }
    };
    projects.push(project);
    return project;
  };
  cloudinary.isConfigured = true;
  cloudinary.uploadImage = async () => {
    uploadNumber += 1;
    return {
      secure_url: `https://res.cloudinary.com/test/image/upload/project-${uploadNumber}.png`,
      public_id: `project-${uploadNumber}`
    };
  };
  cloudinary.deleteImage = async (publicId) => {
    deletedImages.push(publicId);
  };

  const app = require('../app');
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function getToken(pathname, cookie) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      headers: cookie ? { cookie } : {}
    });
    const html = await response.text();
    const token = html.match(/name="_csrf" value="([^"]+)"/);
    assert.ok(token, `Expected a CSRF token on ${pathname}`);
    return {
      token: token[1],
      cookie: cookie || response.headers.get('set-cookie').split(';')[0]
    };
  }

  async function submitImageForm(pathname, cookie, token, fields) {
    const form = new FormData();
    Object.entries(fields).forEach(([name, value]) => form.set(name, value));
    form.set('_csrf', token);
    form.set('image', new Blob([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ], { type: 'image/png' }), 'project.png');
    return fetch(`${baseUrl}${pathname}`, {
      method: 'POST',
      headers: {
        cookie,
        accept: 'application/json',
        'x-requested-with': 'XMLHttpRequest'
      },
      body: form
    });
  }

  try {
    const login = await getToken('/admin/login');
    const loginResponse = await fetch(`${baseUrl}/admin/login`, {
      method: 'POST',
      headers: { cookie: login.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: login.token,
        identity: admin.username,
        password
      }),
      redirect: 'manual'
    });
    assert.equal(loginResponse.status, 302);
    assert.equal(loginResponse.headers.get('location'), '/admin');
    const adminCookie = loginResponse.headers.get('set-cookie').split(';')[0];

    let formState = await getToken('/admin/designs/new', adminCookie);
    const createResponse = await submitImageForm('/admin/designs', adminCookie, formState.token, {
      title: 'Studio Identity',
      description: 'A new concept identity.',
      category: categoryId,
      projectType: 'concept'
    });
    assert.equal(createResponse.status, 201);
    assert.equal(projects[0].projectType, 'concept');
    assert.equal(projects[0].imageUrl, 'https://res.cloudinary.com/test/image/upload/project-1.png');
    assert.equal((await createResponse.json()).redirect, '/admin/designs');

    formState = await getToken(`/admin/designs/${projectId}/edit`, adminCookie);
    const editResponse = await submitImageForm(`/admin/designs/${projectId}/edit`, adminCookie, formState.token, {
      title: 'Studio Identity Updated',
      description: 'Updated and classified.',
      category: categoryId,
      projectType: 'client'
    });
    assert.equal(editResponse.status, 201);
    assert.equal(projects[0].title, 'Studio Identity Updated');
    assert.equal(projects[0].projectType, 'client');
    assert.deepEqual(deletedImages, ['project-1']);

    formState = await getToken('/admin/designs/new', adminCookie);
    const deleteResponse = await fetch(`${baseUrl}/admin/designs/${projectId}/delete`, {
      method: 'POST',
      headers: { cookie: adminCookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: formState.token }),
      redirect: 'manual'
    });
    assert.equal(deleteResponse.status, 302);
    assert.equal(deleteResponse.headers.get('location'), '/admin/designs');
    assert.equal(projects.length, 0);
    assert.deepEqual(deletedImages, ['project-1', 'project-2']);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
