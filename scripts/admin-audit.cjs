// Run: node scripts/admin-audit.cjs [--live]
// Live mode permits SELECT only. All mutation scenarios use an in-memory DB double.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ quiet: true });
process.env.JWT_SECRET = 'local-admin-audit-only-secret';
const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('../src/config/db');
const product = require('../src/controllers/adminProductController');
const member = require('../src/controllers/adminMemberController');
const results = [];
const observations = {};
const record = async (name, fn) => {
    try { await fn(); results.push({ name, pass: true }); }
    catch (error) { results.push({ name, pass: false, detail: error.message }); }
};
const response = () => ({ code: 200, body: undefined,
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    send(body) { this.body = body; return this; }, setHeader() {},
});
const request = (overrides = {}) => ({ params: {}, query: {}, body: {}, auth: { uid: 1 }, ...overrides });
const calls = [];
const state = { missingMember: false, missingProduct: false, failInsert: false };
const mockQuery = async (sql, args = []) => {
    calls.push({ sql, args });
    assert.equal((sql.match(/\?/g) || []).length, args.length, 'SQL placeholder count');
    if (/SELECT c.admin_yn AS adminYn/i.test(sql)) {
        assert.match(sql, /withdrawn_at IS NULL AND us.status_code = 'ACTIVE'/);
        return [args[0] === 3 ? [] : [{ adminYn: args[0] === 1 ? 'Y' : 'N' }]];
    }
    if (/SELECT p_id, p_code FROM products/i.test(sql)) return [[{ p_id: 1, p_code: 'AUDIT' }]];
    if (/SELECT p_id FROM products/i.test(sql)) return [state.missingProduct ? [] : [{ p_id: 1 }]];
    if (/SELECT ps_id FROM product_status/i.test(sql)) return [[{ ps_id: 2 }]];
    if (/SELECT status_id FROM user_status/i.test(sql)) return [[{ status_id: 1 }]];
    if (/SELECT status_id, grade_id, blacklist_yn/i.test(sql)) return [state.missingMember ? [] : [{ status_id: 3, grade_id: 1, blacklist_yn: 'Y' }]];
    if (/SELECT o_id, sku_code/i.test(sql)) return [state.options || []];
    if (/SELECT img_id, img_path/i.test(sql)) return [state.images || []];
    if (/SELECT 1 FROM product_images/i.test(sql)) return [args[1] === '123-2.png' ? [{}] : []];
    if (state.failInsert && /INSERT INTO products/i.test(sql)) throw new Error('simulated DB failure');
    if (/^\s*SELECT/i.test(sql)) return [[]];
    return [{ insertId: 1001, affectedRows: 0 }];
};
const connection = { query: mockQuery,
    async beginTransaction() { calls.push({ sql: 'BEGIN' }); },
    async commit() { calls.push({ sql: 'COMMIT' }); },
    async rollback() { calls.push({ sql: 'ROLLBACK' }); }, release() {},
};
const payload = { productName: 'AUDIT', pCode: 'AUDIT', categoryId: 1,
    originalPrice: 100, sellingPrice: 90, stockQty: 5, shippingAddress: 'audit', returnAddress: 'audit',
    shippingTypeId: 2, shippingFee: 3000, freeShippingMin: 50000, lowStockThreshold: 3,
    unitQuantity: 10, unitName: 'g', unitBaseQuantity: 100, sellingPoint: 'audit',
    returnPolicy: 'audit', deliveryGuide: 'audit',
    existingImages: [{ imgId: 1, imageType: 'THUMB' }, { imgId: 2, imageType: 'DETAIL' }],
};
async function main() {
    const originalQuery = db.query.bind(db);
    if (process.argv.includes('--live')) {
        db.query = (sql, args) => {
            assert.match(sql.trim(), /^SELECT\b/i, 'Live audit only permits SELECT');
            return originalQuery(sql, args);
        };
        await record('live admin read APIs and filter combinations', async () => {
            const p0 = response(); await product.getProduct(request(), p0); assert.equal(p0.code, 200);
            const p1 = response(); await product.getProductList(request(), p1); assert.equal(p1.code, 200);
            observations.productCount = p1.body.pagination.totalCount;
            await record('initial product pagination is numeric', async () => {
                assert.equal(typeof p0.body.pagination.totalCount, 'number');
                assert.ok(Number.isFinite(p0.body.pagination.totalPage));
            });
            await record('initial product list matches first search page', async () => {
                assert.deepEqual(p0.body.listData.map(p => p.p_id), p1.body.ListData.map(p => p.p_id));
            });
            const cats = response(); await product.getCategories(request(), cats); assert.equal(cats.code, 200);
            for (const query of [{ page: '2' }, { category: String(cats.body[0].category_id) },
                { search_text: 'audit-no-match' }, { status: '2,3' }, { price_min: '1', price_max: '100000' }]) {
                const res = response(); await product.getProductList(request({ query }), res); assert.equal(res.code, 200);
            }
            for (const category of cats.body) {
                const res = response(); await product.getCategoryFilters(request({ params: { category_id: category.category_id } }), res);
                assert.equal(res.code, 200);
            }
            if (p1.body.ListData.length) {
                const res = response(); await product.getProductDetail(request({ params: { p_id: p1.body.ListData[0].p_id } }), res);
                assert.equal(res.code, 200);
            }
            const stats = response(); await member.getMember(request(), stats); assert.equal(stats.code, 200);
            const list = response(); await member.getMemberList(request(), list); assert.equal(list.code, 200);
            for (const query of [{ status: 'normal' }, { level: 'normal' }, { joinPeriod: '30' }, { search_text: 'audit-no-match' }, { sort: 'level_desc', page: '2' }]) {
                const res = response(); await member.getMemberList(request({ query }), res); assert.equal(res.code, 200);
            }
            if (list.body.ListData.length) {
                const res = response(); await member.getMemberDetail(request({ params: { m_id: list.body.ListData[0].memberId } }), res);
                assert.equal(res.code, 200);
            }
            const csv = response(); await member.exportMembers(request({ query: { status: 'normal' } }), csv); assert.equal(csv.code, 200);
            const dash = response(); await require('../src/controllers/adminDashBoardController').getDashBoard(request(), dash); assert.equal(dash.code, 200);
        });
    }
    db.query = mockQuery;
    db.getConnection = async () => connection;
    for (const [name, handler, req, expected] of [
        ['invalid product detail', product.getProductDetail, request({ params: { p_id: 'x' } }), 400],
        ['invalid category filter', product.getCategoryFilters, request({ params: { category_id: '-1' } }), 400],
        ['empty product delete', product.deleteProduct, request(), 400],
        ['empty product bulk update', product.updateProductStatuses, request(), 400],
        ['invalid product status', product.updateProductStatuses, request({ body: { productIds: [1], statusCode: 'BAD' } }), 400],
        ['invalid member detail', member.getMemberDetail, request({ params: { m_id: 'x' } }), 400],
        ['empty member delete', member.deleteMembers, request(), 400],
        ['empty member update', member.updateMemberStatuses, request(), 400],
        ['invalid member status', member.updateMemberStatuses, request({ body: { memberIds: [1], status: 'BAD' } }), 400],
        ['malformed product create payload', product.createProduct, request({ body: { payload: '{' } }), 400],
        ['malformed product update payload', product.updateProduct, request({ params: { p_id: 1 }, body: { payload: '{' } }), 400],
        ['missing required product fields', product.createProduct, request({ body: { payload: '{}' } }), 400],
    ]) await record(name, async () => { const res = response(); await handler(req, res); assert.equal(res.code, expected); });
    await record('bulk product status commits', async () => {
        calls.length = 0; const res = response();
        await product.updateProductStatuses(request({ body: { productIds: [1, 1], statusCode: 'ON_SALE', viewYn: 'Y' } }), res);
        assert.equal(res.code, 200); assert.equal(res.body.updatedCount, 1); assert.ok(calls.some(c => c.sql === 'COMMIT'));
    });
    await record('missing bulk product rolls back', async () => {
        state.missingProduct = true; calls.length = 0; const res = response();
        try { await product.updateProductStatuses(request({ body: { productIds: [1], viewYn: 'Y' } }), res);
            assert.equal(res.code, 404); assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
        } finally { state.missingProduct = false; }
    });
    await record('create transaction rolls back DB errors', async () => {
        state.failInsert = true; calls.length = 0; const res = response();
        try { await product.createProduct(request({ body: { payload: JSON.stringify({ saveMode: 'DRAFT' }) } }), res);
            assert.equal(res.code, 500); assert.ok(calls.some(c => c.sql === 'ROLLBACK')); assert.ok(!calls.some(c => c.sql === 'COMMIT'));
        } finally { state.failInsert = false; }
    });
    await record('product update persists all editable fields', async () => {
        calls.length = 0; const res = response();
        await product.updateProduct(request({ params: { p_id: 1 }, body: { payload: JSON.stringify(payload) } }), res);
        assert.equal(res.code, 200);
        const update = calls.find(c => /UPDATE products SET/i.test(c.sql));
        const fields = ['shipping_type_id', 'shipping_fee', 'free_shipping_min', 'low_stock_threshold', 'unit_quantity', 'unit_name', 'unit_base_quantity', 'selling_point', 'return_policy', 'delivery_guide'];
        const missing = fields.filter(f => !update.sql.includes(f));
        assert.deepEqual(missing, [], `Fields ignored on update: ${missing.join(', ')}`);
    });
    await record('member update reports zero for nonexistent members', async () => {
        state.missingMember = true; const res = response();
        try { await member.updateMemberStatuses(request({ body: { memberIds: [999], status: 'normal' } }), res);
            assert.ok(res.code === 404 || res.body.updatedCount === 0, 'Nonexistent member reported as updated');
        } finally { state.missingMember = false; }
    });
    await record('member deletion reports actual affected count', async () => {
        const res = response(); await member.deleteMembers(request({ body: { memberIds: [999] } }), res);
        assert.ok(res.code === 404 || res.body.deletedCount === 0, 'Zero affected rows reported as one deleted');
    });
    await record('member CSV preserves selected status filter', async () => {
        calls.length = 0; await member.exportMembers(request({ query: { status: 'restricted' } }), response());
        assert.ok(calls.some(c => c.args.includes('RESTRICTED')), 'CSV ignores status filter');
    });
    await record('restricted member restored to normal clears blacklist', async () => {
        calls.length = 0;
        await member.updateMemberStatuses(request({ body: { memberIds: [1], status: 'normal' } }), response());
        const update = calls.find(c => /UPDATE customer SET status_id/i.test(c.sql));
        assert.equal(update.args[1], 'N', 'Restored active member remains blacklisted');
    });
    await record('non-draft create succeeds and commits', async () => {
        calls.length = 0; const res = response();
        const file = { originalname: 'audit.png', filename: 'audit.png' };
        await product.createProduct(request({ body: { payload: JSON.stringify(payload) }, files: { thumb: [file], detail: [file] } }), res);
        assert.equal(res.code, 200); assert.ok(calls.some(c => c.sql === 'COMMIT'));
    });
    await record('product delete reports missing record', async () => {
        const res = response(); await product.deleteProduct(request({ body: { p_id: 999 } }), res); assert.equal(res.code, 404);
    });
    await record('linked option creation preserves selected linked option ID', async () => {
        calls.length = 0; const res = response();
        await product.createProduct(request({ body: { payload: JSON.stringify({ saveMode: 'DRAFT', stockQty: 5, options: [{ type: 'LINKED', linkedProductId: 2, linkedOptionId: 22 }] }) } }), res);
        assert.equal(res.code, 201);
        assert.ok(!calls.some(c => /INSERT INTO product_option\s/i.test(c.sql)));
        assert.ok(calls.some(c => /INSERT INTO product_option_link/i.test(c.sql) && c.args.includes(22)), 'linkedOptionId discarded on create');
    });
    await record('option unit quantity preserved, edited or cleared', async () => {
        state.options = [{ o_id: 7, sku_code: 'A', unit_quantity: 12 }];
        try {
            for (const [unitQuantity, expected] of [[undefined, 12], [23, 23], [null, null]]) {
                calls.length = 0;
                const options = [{ type: 'DIRECT', optionId: 7, skuCode: 'A', unitQuantity }];
                const res = response();
                await product.updateProduct(request({ params: { p_id: 1 }, body: { payload: { ...payload, options } } }), res);
                assert.equal(res.code, 200);
                assert.equal(calls.find(c => /UPDATE product_option\s+SET o_name/i.test(c.sql)).args[5], expected);
            }
        } finally { delete state.options; }
    });
    await record('cleanup only failed uploads and unreferenced local images after commit', async () => {
        const removed = [];
        const unlink = fs.promises.unlink;
        fs.promises.unlink = async file => removed.push([path.basename(file), calls.at(-1)?.sql]);
        try {
            const files = { thumb: [{ path: 'new.png', filename: 'new.png', originalname: 'new.png' }] };
            const invalid = response();
            await product.createProduct(request({ files, body: { payload: 'null' } }), invalid);
            assert.equal(invalid.code, 400);
            assert.equal(removed.shift()[0], 'new.png');
            state.failInsert = true;
            await product.createProduct(request({ files, body: { payload: { saveMode: 'DRAFT' } } }), response());
            assert.deepEqual(removed.shift(), ['new.png', 'ROLLBACK']);
            state.failInsert = false;
            state.images = [1, 2, 3, 4].map(id => ({
                img_id: id, img_path: '/public/images/product/thumb/', img_server_name: '123-' + id + '.png'
            }));
            state.images[3].img_path = 'https://example.org/';
            calls.length = 0;
            const res = response();
            await product.updateProduct(request({ params: { p_id: 1 }, files,
                body: { payload: { saveMode: 'DRAFT', existingImages: [{ imgId: 1 }] } } }), res);
            assert.equal(res.code, 200);
            assert.deepEqual(removed.map(([name]) => name), ['123-3.png']);
            const commit = calls.findIndex(c => c.sql === 'COMMIT');
            assert.ok(commit >= 0 && calls.findIndex(c => /SELECT 1 FROM product_images/.test(c.sql)) > commit);
        } finally {
            fs.promises.unlink = unlink;
            state.failInsert = false;
            delete state.images;
        }
    });
    // Actual Express requests verify routing and middleware order; mutation DB remains mocked.
    const app = express(); app.use(express.json());
    for (const [prefix, file] of [['adminProduct', 'adminProductRoutes'], ['adminMember', 'adminMemberRoutes'], ['adminDashBoard', 'adminDashBoardRoutes']]) app.use(`/api/${prefix}`, require(`../src/routes/${file}`));
    const loopback = Object.values(require('node:os').networkInterfaces()).flat()
        .find(info => info.internal && info.family === 'IPv4');
    assert.ok(loopback, 'An internal IPv4 interface is required for the audit');
    const server = await new Promise(resolve => { const s = app.listen(0, loopback.address, () => resolve(s)); });
    const base = `http://${loopback.address}:${server.address().port}`;
    try {
        for (const [name, method, route] of [
            ['product stats', 'GET', 'adminProduct/getData'], ['product search', 'GET', 'adminProduct/searchList'],
            ['categories', 'GET', 'adminProduct/categories'], ['category filters', 'GET', 'adminProduct/filters/1'],
            ['product detail', 'GET', 'adminProduct/detail/1'], ['product delete', 'DELETE', 'adminProduct/deleteData'],
            ['product bulk', 'PUT', 'adminProduct/bulkStatusUpdate'], ['product create', 'POST', 'adminProduct/createData'],
            ['product update', 'PUT', 'adminProduct/updateData/1'], ['member stats', 'GET', 'adminMember/getData'],
            ['member search', 'GET', 'adminMember/searchList'], ['member export', 'GET', 'adminMember/export'],
            ['member detail', 'GET', 'adminMember/detail/1'], ['member delete', 'DELETE', 'adminMember/deleteData'],
            ['member bulk', 'PUT', 'adminMember/bulkStatusUpdate'], ['dashboard', 'GET', 'adminDashBoard/getData'],
        ]) {
            await record(`HTTP unauthenticated ${name}`, async () => { const res = await fetch(`${base}/api/${route}`, { method }); assert.equal(res.status, 401); await res.text(); });
            await record(`HTTP ordinary user ${name}`, async () => {
                const token = jwt.sign({ sub: '2', adminYn: 'N' }, process.env.JWT_SECRET);
                const res = await fetch(`${base}/api/${route}`, { method, headers: { Authorization: `Bearer ${token}` } });
                assert.equal(res.status, 403); await res.text();
            });
        }
        for (const [sub, expected] of [['2', 403], ['3', 401]]) {
            await record(`HTTP stale admin token for uid ${sub}`, async () => {
                const token = jwt.sign({ sub, adminYn: 'Y' }, process.env.JWT_SECRET);
                const res = await fetch(`${base}/api/adminDashBoard/getData`, { headers: { Authorization: `Bearer ${token}` } });
                assert.equal(res.status, expected);
                await res.text();
            });
        }
        await record('HTTP administrator valid invalid-input response', async () => {
            const token = jwt.sign({ sub: '1', adminYn: 'Y' }, process.env.JWT_SECRET);
            const res = await fetch(`${base}/api/adminProduct/detail/invalid`, { headers: { Authorization: `Bearer ${token}` } });
            assert.equal(res.status, 400); await res.text();
        });
        for (const [name, method, route] of [
            ['member delete', 'DELETE', 'adminMember/deleteData'],
            ['member update', 'PUT', 'adminMember/bulkStatusUpdate'],
            ['product update', 'PUT', 'adminProduct/updateData/1'],
            ['product create', 'POST', 'adminProduct/createData'],
        ]) await record(`HTTP empty body ${name} returns 400`, async () => {
            const token = jwt.sign({ sub: '1', adminYn: 'Y' }, process.env.JWT_SECRET);
            const res = await fetch(`${base}/api/${route}`, { method, headers: { Authorization: `Bearer ${token}` } });
            await res.text(); assert.equal(res.status, 400);
        });
        await record('HTTP unsupported image returns structured 400', async () => {
            const token = jwt.sign({ sub: '1', adminYn: 'Y' }, process.env.JWT_SECRET);
            const form = new FormData(); form.set('thumb', new Blob(['audit'], { type: 'text/plain' }), 'audit.txt');
            const res = await fetch(`${base}/api/adminProduct/createData`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
            assert.equal(res.status, 400); const body = await res.json(); assert.equal(body.error.code, 'INVALID_IMAGE');
        });
    } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => results.push({ name: 'audit runner', pass: false, detail: error.message })).finally(async () => {
    await db.end();
    const report = { live: process.argv.includes('--live'), passed: results.filter(r => r.pass).length, failed: results.filter(r => !r.pass).length, observations, results };
    fs.mkdirSync(path.join(__dirname, '../docs'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '../docs/admin-audit-current.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (report.failed) process.exitCode = 1;
});
