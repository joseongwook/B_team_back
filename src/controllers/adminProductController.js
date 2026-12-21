const db = require('../config/db');

exports.getCategories = async (_req, res) => {
    try {
        const [categories] = await db.query(
            "SELECT category_id, category_name, category_high_id AS high_category FROM category WHERE active_yn = 'Y' ORDER BY category_depth, category_id"
        );
        return res.json(categories);
    } catch (error) {
        console.error('카테고리 목록 조회 실패', error);
        return res.status(500).json({ message: '카테고리 목록을 불러오지 못했습니다.' });
    }
};

exports.getCategoryFilters = async (req, res) => {
    const categoryId = Number(req.params.category_id);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
        return res.status(400).json({ message: '올바른 카테고리 번호가 필요합니다.' });
    }

    try {
        const [filters] = await db.query(
            `SELECT f.f_id, f.f_name AS filter_name, f.f_type AS filter_type,
                    fd.fd_id, fd.f_option
             FROM filter_info fi
             INNER JOIN filter f ON f.f_id = fi.f_id
             INNER JOIN category c ON c.category_id = fi.category_id
             LEFT JOIN filter_details fd ON fd.f_id = f.f_id
             WHERE fi.category_id = ? AND c.active_yn = 'Y'
             ORDER BY f.f_id, fd.sort_order, fd.fd_id`,
            [categoryId]
        );
        const filtersById = new Map();
        filters.forEach((filter) => {
            if (!filtersById.has(filter.f_id)) {
                filtersById.set(filter.f_id, {
                    filter_id: filter.f_id,
                    filter_name: filter.filter_name,
                    filter_type: filter.filter_type,
                    options: [],
                });
            }
            if (filter.fd_id !== null) {
                filtersById.get(filter.f_id).options.push({
                    option_id: filter.fd_id,
                    option_name: filter.f_option,
                });
            }
        });
        return res.json(Array.from(filtersById.values()));
    } catch (error) {
        console.error('카테고리 필터 조회 실패', error);
        return res.status(500).json({ message: '카테고리 필터를 불러오지 못했습니다.' });
    }
};

exports.getProduct = async (req, res) => {

    const [productCount] = await db.query("select count(*) as count from products where del_yn = 'N'");
    const [normalCount] = await db.query("select count(*) as count from products where p_view_yn = 'Y' and p_status = '2' and del_yn = 'N'");
    const [hiddenCount] = await db.query("select count(*) as count from products where p_view_yn = 'N' or p_status = '3' and del_yn = 'N'");
    const [lowStock] = await db.query("select p.p_id,p.p_name,sum(po.stock_qty) as stockQty,p.low_stock_threshold  from products p inner join product_option po on p.p_id = po.p_id where del_yn = 'N' group by po.p_id having sum(po.stock_qty) < 10 and sum(po.stock_qty) > 0");

    const [category] = await db.query("select category_id,category_name from category where active_yn = 'Y' and category_depth = 1");
    const [initListData] = await db.query("select case when t.img_path like 'http%' then concat(t.img_path,t.img_server_name) else concat('http://localhost:5000',t.img_path,t.img_server_name) end as image,p.p_id,p.p_name,p.brand_name,c.category_name as category_name,(select c.category_name from category c2 where c.category_high_id  = c2.category_id) as high_category_name,(select sum(stock_qty) from product_option po where po.p_id = p.p_id group by p_id) qty,(select ps_name from product_status ps where p.p_status = ps.ps_id) as status,COALESCE((SELECT pd.discount_price FROM product_discount pd WHERE pd.p_id = p.p_id AND pd.active_yn = 'Y' AND pd.start_at <= NOW() AND pd.end_at > NOW() AND pd.discount_type IN ('SPECIAL', 'SALE') ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 WHEN 'SALE' THEN 2 END, pd.start_at DESC, pd.discount_id DESC LIMIT 1),p.p_price) AS price from products p inner join product_images t on t.p_id = p.p_id and t.image_type = 'THUMB' inner join category c on p.category_id = c.category_id where p.del_yn = 'N' and c.active_yn = 'Y' order by p.p_id DESC limit 1,5");

    const data = {
        productCount: productCount,
        normalCount: normalCount,
        hiddenCount: hiddenCount,
        lowStock: lowStock,
        listData: initListData,
        category: category,
        pagination: {
            totalCount: initListData.totalCount,
            page: 1,
            limit: 5,
            totalPage: Math.ceil(initListData.totalCount / 5),
        }
    }
    res.json(data);
}

exports.getProductList = async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 5;
    const offset = (page - 1) * limit;
    const conditions = ["p.del_yn = 'N'", "c.active_yn = 'Y'"];
    const params = [];
    const priceExpression = "COALESCE((SELECT pd.discount_price FROM product_discount pd WHERE pd.p_id = p.p_id AND pd.active_yn = 'Y' AND pd.start_at <= NOW() AND pd.end_at > NOW() AND pd.discount_type IN ('SPECIAL', 'SALE') ORDER BY CASE pd.discount_type WHEN 'SPECIAL' THEN 1 WHEN 'SALE' THEN 2 END, pd.start_at DESC, pd.discount_id DESC LIMIT 1), p.p_price)";
    if (req.query.category) {
        conditions.push(`(
            c.category_id = ?
            OR c.category_high_id = ?
            OR c.category_high_id IN (
                SELECT child.category_id
                FROM category child
                WHERE child.category_high_id = ?
            )
        )`);
        params.push(req.query.category, req.query.category, req.query.category);
    }

    if (typeof req.query.search_text === 'string' && req.query.search_text.trim()) {
        const keyword = `%${req.query.search_text.trim()}%`;
        conditions.push("(p.p_name LIKE ? OR p.brand_name LIKE ? OR c.category_name LIKE ? OR p.p_code LIKE ? OR CAST(p.p_id AS CHAR) LIKE ?)");
        params.push(keyword, keyword, keyword, keyword, keyword);
    }

    const statuses = (Array.isArray(req.query.status) ? req.query.status : [req.query.status])
        .filter((status) => status !== undefined && status !== null)
        .flatMap((status) => String(status).split(','))
        .map((status) => status.trim())
        .filter(Boolean);

    if (statuses.length > 0) {
        conditions.push(`p.p_status IN (${statuses.map(() => '?').join(', ')})`);
        params.push(...statuses);
    }

    if (req.query.price_min !== undefined && req.query.price_min !== '') {
        conditions.push(`${priceExpression} >= ?`);
        params.push(req.query.price_min);
    }

    if (req.query.price_max !== undefined && req.query.price_max !== '') {
        conditions.push(`${priceExpression} <= ?`);
        params.push(req.query.price_max);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const fromClause = "FROM products p INNER JOIN product_images t ON t.p_id = p.p_id AND t.image_type = 'THUMB' INNER JOIN category c ON p.category_id = c.category_id";
    const [ListData] = await db.query(
        `SELECT CASE WHEN t.img_path LIKE 'http%' THEN CONCAT(t.img_path, t.img_server_name) ELSE CONCAT('http://localhost:5000', t.img_path, t.img_server_name) END AS image, p.p_id, p.p_name, p.brand_name, (SELECT c2.category_name FROM category c2 WHERE c.category_high_id = c2.category_id) AS high_category_name, c.category_name AS category_name, (SELECT SUM(stock_qty) FROM product_option po WHERE po.p_id = p.p_id GROUP BY p_id) qty, (SELECT ps_name FROM product_status ps WHERE p.p_status = ps.ps_id) AS status, ${priceExpression} AS price ${fromClause} ${whereClause} ORDER BY p.p_id DESC LIMIT ? OFFSET ?`,
        [...params, limit, offset]
    );

    const [countRows] = await db.query(
        `SELECT COUNT(DISTINCT p.p_id) AS count ${fromClause} ${whereClause}`,
        params
    );
    const totalCount = countRows[0].count;
    const data = {
        productCount: totalCount,
        ListData: ListData,
        pagination: {
            totalCount,
            page,
            limit,
            totalPage: Math.ceil(totalCount / limit),
        }
    }
    res.json(data);
}

exports.getProductDetail = async (req, res) => {
    const productId = Number(req.params.p_id);
    if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ message: '올바른 상품번호가 필요합니다.' });
    }

    try {
        const [productRows] = await db.query(
            `SELECT p.*,
                    ps.ps_name AS status_name,
                    ps.status_code,
                    c.category_name AS category_name,
                    c2.category_name AS middle_category_name,
                    c3.category_name AS root_category_name,
                    COALESCE((SELECT SUM(po.stock_qty)
                              FROM product_option po
                              WHERE po.p_id = p.p_id AND po.active_yn = 'Y'), 0) AS stock_qty,
                    COALESCE((SELECT SUM(oi.quantity)
                              FROM order_item oi
                              WHERE oi.p_id = p.p_id), 0) AS sold_qty,
                    COALESCE(review_stats.average_rating, 0) AS average_rating,
                    COALESCE(review_stats.review_count, 0) AS review_count
             FROM products p
             LEFT JOIN product_status ps ON ps.ps_id = p.p_status
             LEFT JOIN category c ON c.category_id = p.category_id
             LEFT JOIN category c2 ON c2.category_id = c.category_high_id
             LEFT JOIN category c3 ON c3.category_id = c2.category_high_id
             LEFT JOIN (
                 SELECT oi.p_id, ROUND(AVG(r.rating), 1) AS average_rating,
                        COUNT(r.review_id) AS review_count
                 FROM order_item oi
                 INNER JOIN review r
                     ON r.order_item_id = oi.order_item_id AND r.visible_yn = 'Y'
                 GROUP BY oi.p_id
             ) review_stats ON review_stats.p_id = p.p_id
             WHERE p.p_id = ? AND p.del_yn = 'N'
             LIMIT 1`,
            [productId]
        );

        if (productRows.length === 0) {
            return res.status(404).json({ message: '상품을 찾을 수 없습니다.' });
        }

        const [images] = await db.query(
            `SELECT img_id, img_name, img_server_name, img_path,
                    CASE
                        WHEN img_path LIKE 'http%' THEN CONCAT(img_path, img_server_name)
                        ELSE CONCAT('http://localhost:5000', img_path, img_server_name)
                    END AS image_url,
                    image_type, sort_order
             FROM product_images
             WHERE p_id = ?
             ORDER BY FIELD(image_type, 'THUMB', 'MAIN', 'SUB', 'DETAIL'), sort_order`,
            [productId]
        );

        const [options] = await db.query(
            `SELECT o_id, o_name, sku_code, price_delta, stock_qty,
                    active_yn, sort_order, unit_quantity, is_default
             FROM product_option
             WHERE p_id = ? AND active_yn = 'Y'
             ORDER BY sort_order, o_id`,
            [productId]
        );

        const [linkedOptions] = await db.query(
            `SELECT l.link_id, l.linked_p_id, l.linked_o_id, l.option_label,
                    l.sort_order, l.active_yn,
                    lp.p_name AS linked_product_name
             FROM product_option_link l
             LEFT JOIN products lp ON lp.p_id = l.linked_p_id
             WHERE l.p_id = ?
             ORDER BY l.sort_order, l.link_id`,
            [productId]
        );

        const [discounts] = await db.query(
            `SELECT discount_id, discount_type, discount_price,
                    start_at, end_at, active_yn
             FROM product_discount
             WHERE p_id = ?
             ORDER BY start_at DESC`,
            [productId]
        );

        const [notices] = await db.query(
            `SELECT pi_id, pi_name, pi_desc, sort_order
             FROM product_info
             WHERE p_id = ?
             ORDER BY sort_order, pi_id`,
            [productId]
        );

        const [filters] = await db.query(
            `SELECT pf.pf_id, pf.numeric_value,
                    f.f_name, f.f_type, fd.f_option
             FROM product_filter pf
             LEFT JOIN filter f ON f.f_id = pf.f_id
             LEFT JOIN filter_details fd ON fd.fd_id = pf.fd_id
             WHERE pf.p_id = ?
             ORDER BY pf.pf_id`,
            [productId]
        );

        const [history] = await db.query(
            `SELECT change_id, action_type, before_data, after_data,
                    reason, created_at
             FROM product_change_history
             WHERE p_id = ?
             ORDER BY created_at DESC
             LIMIT 20`,
            [productId]
        ).catch(() => [[]]);

        return res.json({
            product: productRows[0],
            images,
            options,
            linkedOptions,
            discounts,
            notices,
            filters,
            history,
        });
    } catch (error) {
        console.error('상품 상세 조회 실패', error);
        return res.status(500).json({ message: '상품 상세 정보를 불러오지 못했습니다.' });
    }
};

exports.deleteProduct = async (req, res) => {
    const productId = req.body && req.body.p_id;

    if (productId === undefined || productId === null || productId === '') {
        return res.status(400).json({ message: 'p_id is required' });
    }

    try {
        const [result] = await db.query("update products set del_yn = 'Y', p_view_yn = 'N' where p_id = ?",[productId]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Product not found' });
        }

        return res.json({
            message: 'Product deleted',
            p_id: productId,
            affectedRows: result.affectedRows,
        });
    } catch (error) {
        console.error(`상품 삭제 실패 (상품번호: ${productId})`, error);
        return res.status(500).json({ message: 'Failed to delete product' });
    }
}

exports.updateProductStatuses = async (req, res) => {
    const { productIds, statusCode, viewYn } = req.body || {};
    const allowedStatusCodes = ['ON_SALE', 'SUSPENDED', 'SOLD_OUT'];

    if (!Array.isArray(productIds) || productIds.length === 0) {
        return res.status(400).json({ message: '변경할 상품을 하나 이상 선택해 주세요.' });
    }

    const normalizedIds = [...new Set(productIds.map(Number))];
    if (normalizedIds.some((id) => !Number.isInteger(id) || id <= 0)) {
        return res.status(400).json({ message: '상품번호가 올바르지 않습니다.' });
    }
    if (statusCode !== undefined && !allowedStatusCodes.includes(statusCode)) {
        return res.status(400).json({ message: '선택한 판매 상태가 올바르지 않습니다.' });
    }
    if (viewYn !== undefined && viewYn !== 'Y' && viewYn !== 'N') {
        return res.status(400).json({ message: '선택한 노출 상태가 올바르지 않습니다.' });
    }
    if (statusCode === undefined && viewYn === undefined) {
        return res.status(400).json({ message: '변경할 상태를 선택해 주세요.' });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const placeholders = normalizedIds.map(() => '?').join(', ');
        const [products] = await connection.query(
            `SELECT p_id FROM products WHERE p_id IN (${placeholders}) AND del_yn = 'N' FOR UPDATE`,
            normalizedIds
        );
        if (products.length !== normalizedIds.length) {
            await connection.rollback();
            return res.status(404).json({ message: '선택한 상품 중 존재하지 않거나 삭제된 상품이 있습니다.' });
        }

        const updates = [];
        const values = [];
        if (statusCode !== undefined) {
            const [statuses] = await connection.query(
                'SELECT ps_id FROM product_status WHERE status_code = ? LIMIT 1',
                [statusCode]
            );
            if (statuses.length === 0) {
                await connection.rollback();
                return res.status(400).json({ message: '선택한 판매 상태를 찾을 수 없습니다.' });
            }
            updates.push('p_status = ?');
            values.push(statuses[0].ps_id);
        }
        if (viewYn !== undefined) {
            updates.push('p_view_yn = ?');
            values.push(viewYn);
        }
        updates.push('last_update_date = NOW()');
        values.push(...normalizedIds);

        await connection.query(
            `UPDATE products SET ${updates.join(', ')} WHERE p_id IN (${placeholders})`,
            values
        );
        await connection.commit();
        return res.json({
            message: `${normalizedIds.length}개 상품의 상태를 변경했습니다.`,
            updatedCount: normalizedIds.length,
        });
    } catch (error) {
        await connection.rollback();
        console.error('상품 일괄 상태 변경 실패', error);
        return res.status(500).json({ message: '상품 상태를 변경하지 못했습니다.' });
    } finally {
        connection.release();
    }
};

const toNullableNumber = (value) => {
    if (value === '' || value === null || value === undefined) return null;
    const number = Number(String(value).replace(/,/g, '').trim());
    return Number.isFinite(number) ? number : null;
};

const toNullableText = (value) => {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text || null;
};

const getProductSaveError = (error) => {
    if (error instanceof SyntaxError) {
        return {
            status: 400,
            code: 'INVALID_PRODUCT_PAYLOAD',
            title: '상품 입력 데이터 형식이 올바르지 않습니다.',
            cause: '전송된 상품 정보가 올바른 형식으로 해석되지 않았습니다.',
            action: '화면을 새로고침한 뒤 상품 정보를 다시 저장해 주세요.',
        };
    }

    if (error.code === 'PRODUCT_CANNOT_LINK_TO_SELF') {
        return {
            status: 400,
            code: error.code,
            title: '자기 상품은 연결 옵션으로 추가할 수 없습니다.',
            cause: error.message,
            action: '다른 상품을 선택해 주세요.',
        };
    }

    if (error.statusCode) {
        return {
            status: error.statusCode,
            code: error.code || 'INVALID_PRODUCT_DATA',
            title: '입력 정보를 확인해 주세요.',
            cause: error.message,
            action: '필터 값과 선택 항목을 확인한 뒤 다시 저장해 주세요.',
        };
    }

    if (error.code === 'ER_DUP_ENTRY' && String(error.sqlMessage).includes('uq_product_option_sku_code')) {
        return {
            status: 409,
            code: 'DUPLICATE_SKU',
            title: 'SKU 코드가 중복되었습니다.',
            cause: '다른 상품 옵션에서 이미 사용 중인 SKU 코드입니다.',
            action: '각 옵션의 SKU 코드를 서로 다르게 입력해 주세요.',
        };
    }

    if (String(error.sqlMessage).includes('ck_product_filter_value')) {
        return {
            status: 400,
            code: 'INVALID_PRODUCT_FILTER',
            title: '상품 필터 값이 올바르지 않습니다.',
            cause: '선택한 필터 값이 DB에 등록된 옵션과 일치하지 않거나 숫자 필터 값이 비어 있습니다.',
            action: '카테고리 필터를 다시 선택하고 입력값을 확인해 주세요.',
        };
    }

    if (error.code === 'ER_DUP_ENTRY') {
        return {
            status: 409,
            code: 'DUPLICATE_PRODUCT_DATA',
            title: '중복된 값이 있습니다.',
            cause: '상품번호, 옵션 코드 등 고유해야 하는 값이 이미 등록되어 있습니다.',
            action: '입력한 상품번호와 옵션 코드를 확인해 주세요.',
        };
    }

    if (error.code === 'ER_ROW_IS_REFERENCED_2'
        && String(error.sqlMessage).includes('fk_order_item_p_id_o_id')) {
        return {
            status: 409,
            code: 'PRODUCT_OPTION_HAS_ORDERS',
            title: '주문 이력이 있는 상품 옵션입니다.',
            cause: '이 옵션을 과거 주문 내역에서 사용 중이므로 삭제할 수 없습니다.',
            action: '옵션을 삭제하지 말고 비활성화하거나 기존 옵션을 수정해 주세요.',
        };
    }

    if (error.code === 'ER_NO_REFERENCED_ROW_2' || error.code === 'ER_ROW_IS_REFERENCED_2') {
        return {
            status: 400,
            code: 'INVALID_REFERENCE',
            title: '연결된 정보를 찾을 수 없습니다.',
            cause: '선택한 카테고리, 배송 유형 또는 필터 옵션이 DB에 존재하지 않습니다.',
            action: '목록을 다시 불러와 유효한 항목을 선택해 주세요.',
        };
    }

    return {
        status: 500,
        code: 'PRODUCT_SAVE_FAILED',
        title: '상품 저장 중 서버 오류가 발생했습니다.',
        cause: '서버 또는 데이터베이스에서 요청을 처리하지 못했습니다.',
        action: '입력 내용을 확인하고 다시 시도해 주세요. 문제가 계속되면 서버 로그를 확인해 주세요.',
    };
};

const respondWithProductSaveError = (res, error, fallbackMessage) => {
    const reason = getProductSaveError(error);
    return res.status(reason.status).json({
        message: fallbackMessage,
        error: reason,
    });
};

const saveProductFilters = async (connection, categoryId, productId, filters) => {
    for (const filter of filters) {
        const filterName = toNullableText(filter?.name);
        if (filterName === '브랜드' || filterName === '브랜드명') continue;
        let value = filter?.value;
        if (value === '' || value === null || value === undefined) continue;

        if (Array.isArray(value)) {
            if (value.length === 0) continue;
            if (value.length !== 1) {
                const error = new Error(`필터 '${filterName}'은 하나만 선택할 수 있습니다.`);
                error.statusCode = 400;
                throw error;
            }
            [value] = value;
        }

        const [filterRows] = await connection.query(
            `SELECT f.f_id, f.f_type
             FROM filter_info fi
             INNER JOIN filter f ON f.f_id = fi.f_id
             WHERE fi.category_id = ? AND f.f_name = ?
             LIMIT 1`,
            [categoryId, filterName]
        );
        if (filterRows.length === 0) {
            const error = new Error(`카테고리에서 필터 '${filterName}'을 찾을 수 없습니다.`);
            error.statusCode = 400;
            throw error;
        }

        const { f_id: filterId, f_type: filterType } = filterRows[0];
        let fdId = null;
        let numericValue = null;
        if (filterType === 'RANGE') {
            numericValue = toNullableNumber(value);
            if (numericValue === null) {
                const error = new Error(`필터 '${filterName}'에는 숫자 값이 필요합니다.`);
                error.statusCode = 400;
                throw error;
            }
        } else {
            const [detailRows] = await connection.query(
                'SELECT fd_id FROM filter_details WHERE f_id = ? AND f_option = ? LIMIT 1',
                [filterId, String(value)]
            );
            fdId = detailRows[0]?.fd_id || null;
            if (!fdId) {
                const error = new Error(`필터 '${filterName}'의 선택값을 DB에서 찾을 수 없습니다.`);
                error.statusCode = 400;
                throw error;
            }
        }

        await connection.query(
            'INSERT INTO product_filter (p_id, f_id, fd_id, numeric_value) VALUES (?, ?, ?, ?)',
            [productId, filterId, fdId, numericValue]
        );
    }
};

const saveUpdatedProductOptions = async (connection, productId, options, stockQty, productCode) => {
    const [existingOptions] = await connection.query(
        'SELECT o_id, sku_code FROM product_option WHERE p_id = ? FOR UPDATE',
        [productId]
    );
    const usedOptionIds = new Set();
    const directOptions = options.filter((option) => option.type === 'DIRECT');
    const optionsToSave = directOptions.length > 0
        ? directOptions
        : !options.some((option) => option.type === 'LINKED') && stockQty !== null
            ? [{
                type: 'DIRECT',
                optionName: '기본 옵션',
                skuCode: `SKU-${productCode}`,
                stockQty,
                priceDelta: 0,
                isDefault: true,
            }]
            : [];

    for (let index = 0; index < optionsToSave.length; index += 1) {
        const option = optionsToSave[index];
        const explicitOptionId = Number(option.optionId)
            || Number(/^direct-(\d+)$/.exec(String(option.id || ''))?.[1]);
        const byId = existingOptions.find((item) => (
            !usedOptionIds.has(Number(item.o_id))
            && explicitOptionId > 0
            && Number(item.o_id) === explicitOptionId
        ));
        const skuCode = toNullableText(option.skuCode) || `SKU-${productCode}-${index + 1}`;
        const existingOption = byId || existingOptions.find((item) => (
            !usedOptionIds.has(Number(item.o_id))
            && String(item.sku_code || '') === skuCode
        ));
        const values = [
            toNullableText(option.optionName),
            skuCode,
            toNullableNumber(option.priceDelta) ?? 0,
            toNullableNumber(option.stockQty) ?? 0,
            index,
            option.isDefault ? 'Y' : 'N',
        ];

        if (existingOption) {
            const optionId = Number(existingOption.o_id);
            usedOptionIds.add(optionId);
            await connection.query(
                `UPDATE product_option
                 SET o_name = ?, sku_code = ?, price_delta = ?, stock_qty = ?,
                     active_yn = 'Y', sort_order = ?, unit_quantity = NULL, is_default = ?
                 WHERE p_id = ? AND o_id = ?`,
                [...values, productId, optionId]
            );
        } else {
            await connection.query(
                `INSERT INTO product_option (
                    p_id, o_name, sku_code, price_delta, stock_qty,
                    active_yn, sort_order, unit_quantity, is_default
                ) VALUES (?, ?, ?, ?, ?, 'Y', ?, NULL, ?)`,
                [productId, ...values]
            );
        }
    }

    const removedOptionIds = existingOptions
        .map((option) => Number(option.o_id))
        .filter((optionId) => !usedOptionIds.has(optionId));
    if (removedOptionIds.length > 0) {
        const placeholders = removedOptionIds.map(() => '?').join(', ');
        await connection.query(
            `UPDATE product_option po
             SET active_yn = 'N'
             WHERE po.p_id = ? AND po.o_id IN (${placeholders})
               AND EXISTS (
                   SELECT 1
                   FROM order_item oi
                   WHERE oi.p_id = po.p_id AND oi.o_id = po.o_id
               )`,
            [productId, ...removedOptionIds]
        );
        await connection.query(
            `DELETE FROM product_option
             WHERE p_id = ? AND o_id IN (${placeholders})
               AND NOT EXISTS (
                   SELECT 1
                   FROM order_item oi
                   WHERE oi.p_id = product_option.p_id
                     AND oi.o_id = product_option.o_id
               )`,
            [productId, ...removedOptionIds]
        );
    }

    await connection.query('DELETE FROM product_option_link WHERE p_id = ?', [productId]);
    for (let index = 0; index < options.length; index += 1) {
        const option = options[index];
        if (option.type !== 'LINKED') continue;
        const linkedProductId = toNullableNumber(option.linkedProductId);
        if (!linkedProductId) continue;
        if (linkedProductId === productId) {
            const error = new Error('상품을 자기 자신의 연결 옵션으로 추가할 수 없습니다.');
            error.statusCode = 400;
            error.code = 'PRODUCT_CANNOT_LINK_TO_SELF';
            throw error;
        }

        await connection.query(
            `INSERT INTO product_option_link (
                p_id, linked_p_id, linked_o_id, option_label, sort_order, active_yn
            ) VALUES (?, ?, ?, ?, ?, 'Y')`,
            [
                productId,
                linkedProductId,
                toNullableNumber(option.linkedOptionId),
                toNullableText(option.optionName),
                index,
            ]
        );
    }
};

exports.createProduct = async (req, res) => {
    const connection = await db.getConnection();

    try {
        const payload = JSON.parse(req.body.payload || '{}');
        const isDraft = payload.saveMode === 'DRAFT';
        const pCode = toNullableText(payload.pCode) || `P-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

        const originalPrice = toNullableNumber(payload.originalPrice);
        const sellingPrice = toNullableNumber(payload.sellingPrice);
        const stockQty = toNullableNumber(payload.stockQty);
        const categoryId = toNullableNumber(payload.categoryId);

        if (!isDraft) {
            const requiredErrors = [];
            if (!toNullableText(payload.productName)) requiredErrors.push('상품명');
            if (!pCode) requiredErrors.push('상품번호');
            if (!categoryId) requiredErrors.push('카테고리');
            if (originalPrice === null || originalPrice < 0) requiredErrors.push('정가');
            if (sellingPrice === null || sellingPrice < 0) requiredErrors.push('판매가');
            if (stockQty === null || !Number.isInteger(stockQty) || stockQty < 0) requiredErrors.push('재고');
            if (!toNullableText(payload.shippingAddress)) requiredErrors.push('배송지');
            if (!toNullableText(payload.returnAddress)) requiredErrors.push('반품주소');
            if (!req.files?.thumb) requiredErrors.push('썸네일 이미지');
            if (!req.files?.detail?.length) requiredErrors.push('상세 이미지');
            if (requiredErrors.length > 0) {
                const message = `필수 항목을 확인해 주세요: ${requiredErrors.join(', ')}`;
                return res.status(400).json({
                    message,
                    error: {
                        code: 'REQUIRED_PRODUCT_FIELDS',
                        title: '필수 상품 정보가 입력되지 않았습니다.',
                        cause: message,
                        action: '표시된 필수 항목을 입력한 뒤 다시 저장해 주세요.',
                    },
                });
            }
        }

        await connection.beginTransaction();

        const statusCode = isDraft ? 'DRAFT' : (toNullableText(payload.statusCode) || 'ON_SALE');
        const [statusRows] = await connection.query(
            'SELECT ps_id FROM product_status WHERE status_code = ? LIMIT 1',
            [statusCode]
        );
        let statusId = statusRows[0]?.ps_id;
        if (!statusId) {
            const [draftStatusRows] = await connection.query(
                'SELECT ps_id FROM product_status WHERE status_code = ? LIMIT 1',
                ['DRAFT']
            );
            statusId = draftStatusRows[0]?.ps_id;
        }

        const [result] = await connection.query(
            `INSERT INTO products (
                p_code, p_name, category_id, brand_name, manufacturer, p_status, p_view_yn,
                shipping_type_id, p_original_price, p_price, p_address, del_yn,
                return_address, shipping_fee, free_shipping_min, rocket_growth_yn,
                low_stock_threshold, unit_quantity, unit_name, unit_base_quantity,
                selling_point, return_policy, delivery_guide
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'N', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                pCode,
                toNullableText(payload.productName),
                categoryId,
                toNullableText(payload.brandName),
                toNullableText(payload.manufacturer),
                statusId,
                isDraft ? 'N' : (payload.viewYn === 'Y' ? 'Y' : 'N'),
                toNullableNumber(payload.shippingTypeId),
                originalPrice,
                sellingPrice,
                toNullableText(payload.shippingAddress),
                toNullableText(payload.returnAddress),
                toNullableNumber(payload.shippingFee) ?? 0,
                toNullableNumber(payload.freeShippingMin),
                payload.rocketGrowthYn === 'Y' ? 'Y' : 'N',
                toNullableNumber(payload.lowStockThreshold) ?? 10,
                toNullableNumber(payload.unitQuantity),
                toNullableText(payload.unitName),
                toNullableNumber(payload.unitBaseQuantity),
                toNullableText(payload.sellingPoint),
                toNullableText(payload.returnPolicy),
                toNullableText(payload.deliveryGuide),
            ]
        );

        const pId = result.insertId;

        const imageGroups = [
            ['THUMB', req.files?.thumb || []],
            ['MAIN', req.files?.main || []],
            ['SUB', req.files?.sub || []],
            ['DETAIL', req.files?.detail || []],
        ];

        for (const [imageType, files] of imageGroups) {
            for (let index = 0; index < files.length; index += 1) {
                const file = files[index];
                await connection.query(
                    `INSERT INTO product_images (
                        img_name, img_server_name, img_path, p_id, image_type, sort_order
                    ) VALUES (?, ?, ?, ?, ?, ?)`,
                    [
                        file.originalname,
                        file.filename,
                        `/public/images/product/${imageType.toLowerCase()}/`,
                        pId,
                        imageType,
                        index,
                    ]
                );
            }
        }

        const options = Array.isArray(payload.options) ? payload.options : [];
        for (let index = 0; index < options.length; index += 1) {
            const option = options[index];
            if (option.type === 'DIRECT') {
                await connection.query(
                    `INSERT INTO product_option (
                        p_id, o_name, sku_code, price_delta, stock_qty,
                        active_yn, sort_order, unit_quantity, is_default
                    ) VALUES (?, ?, ?, ?, ?, 'Y', ?, NULL, ?)`,
                    [
                        pId,
                        toNullableText(option.optionName),
                        toNullableText(option.skuCode),
                        toNullableNumber(option.priceDelta) ?? 0,
                        toNullableNumber(option.stockQty) ?? 0,
                        index,
                        option.isDefault ? 'Y' : 'N',
                    ]
                );
            } else if (option.type === 'LINKED') {
                const linkedProductId = toNullableNumber(option.linkedProductId);
                if (linkedProductId === pId) {
                    const error = new Error('상품을 자기 자신의 연결 옵션으로 추가할 수 없습니다.');
                    error.statusCode = 400;
                    error.code = 'PRODUCT_CANNOT_LINK_TO_SELF';
                    throw error;
                }
                if (linkedProductId) {
                    await connection.query(
                        `INSERT INTO product_option_link (
                            p_id, linked_p_id, linked_o_id, option_label, sort_order, active_yn
                        ) VALUES (?, ?, NULL, ?, ?, 'Y')`,
                        [pId, linkedProductId, toNullableText(option.optionName), index]
                    );
                }
            }
        }

        const hasDirectOption = options.some((option) => option.type === 'DIRECT');
        if (!hasDirectOption && stockQty !== null) {
            await connection.query(
                `INSERT INTO product_option (
                    p_id, o_name, sku_code, price_delta, stock_qty,
                    active_yn, sort_order, unit_quantity, is_default
                ) VALUES (?, '기본 옵션', ?, 0, ?, 'Y', 0, NULL, 'Y')`,
                [pId, `SKU-${pCode}`, stockQty]
            );
        }

        const discounts = [
            ['SALE', payload.normalDiscount, payload.normalStartAt, payload.normalEndAt, payload.normalSaleActive],
            ['SPECIAL', payload.flashDiscount, payload.flashStartAt, payload.flashEndAt, payload.flashSaleActive],
        ];
        for (const [discountType, discountPrice, startAt, endAt, active] of discounts) {
            if (active === 'Y') {
                await connection.query(
                    `INSERT INTO product_discount (
                        p_id, discount_type, discount_price, start_at, end_at, active_yn
                    ) VALUES (?, ?, ?, ?, ?, 'Y')`,
                    [pId, discountType, toNullableNumber(discountPrice) ?? 0, startAt || null, endAt || null]
                );
            }
        }

        const notices = Array.isArray(payload.notices) ? payload.notices : [];
        for (let index = 0; index < notices.length; index += 1) {
            const notice = notices[index];
            if (toNullableText(notice.title) || toNullableText(notice.content)) {
                await connection.query(
                    'INSERT INTO product_info (p_id, pi_name, pi_desc, sort_order) VALUES (?, ?, ?, ?)',
                    [pId, toNullableText(notice.title), toNullableText(notice.content), index]
                );
            }
        }

        const filters = Array.isArray(payload.filters) ? payload.filters : [];
        await saveProductFilters(connection, categoryId, pId, filters);

        await connection.commit();
        return res.status(isDraft ? 201 : 200).json({
            message: isDraft ? '상품이 임시저장되었습니다.' : '상품이 등록되었습니다.',
            p_id: pId,
            p_code: pCode,
        });
    } catch (error) {
        await connection.rollback();
        console.error('상품 저장 실패', error);
        return respondWithProductSaveError(res, error, '상품을 저장하지 못했습니다.');
    } finally {
        connection.release();
    }
};

exports.updateProduct = async (req, res) => {
    const productId = Number(req.params.p_id);
    if (!Number.isInteger(productId) || productId <= 0) {
        return res.status(400).json({ message: '올바른 상품번호가 필요합니다.' });
    }

    let payload;
    try {
        payload = JSON.parse(req.body.payload || '{}');
    } catch (error) {
        return res.status(400).json({ message: '상품 데이터 형식이 올바르지 않습니다.' });
    }

    const connection = await db.getConnection();
    try {
        const [currentRows] = await connection.query(
            "SELECT p_id, p_code FROM products WHERE p_id = ? AND del_yn = 'N' LIMIT 1",
            [productId]
        );
        if (currentRows.length === 0) {
            return res.status(404).json({ message: '수정할 상품을 찾을 수 없습니다.' });
        }

        const isDraft = payload.saveMode === 'DRAFT';
        const originalPrice = toNullableNumber(payload.originalPrice);
        const sellingPrice = toNullableNumber(payload.sellingPrice);
        const categoryId = toNullableNumber(payload.categoryId);
        const stockQty = toNullableNumber(payload.stockQty);
        const retainedImages = Array.isArray(payload.existingImages) ? payload.existingImages : [];

        if (!isDraft) {
            const requiredErrors = [];
            if (!toNullableText(payload.productName)) requiredErrors.push('상품명');
            if (!toNullableText(payload.pCode) && !currentRows[0].p_code) requiredErrors.push('상품번호');
            if (!categoryId) requiredErrors.push('카테고리');
            if (originalPrice === null || originalPrice < 0) requiredErrors.push('정가');
            if (sellingPrice === null || sellingPrice < 0) requiredErrors.push('판매가');
            if (stockQty === null || !Number.isInteger(stockQty) || stockQty < 0) requiredErrors.push('재고');
            if (!toNullableText(payload.shippingAddress)) requiredErrors.push('배송지');
            if (!toNullableText(payload.returnAddress)) requiredErrors.push('반품주소');
            const hasThumb = retainedImages.some((image) => image.imageType === 'THUMB') || req.files?.thumb?.length;
            const hasDetail = retainedImages.some((image) => image.imageType === 'DETAIL') || req.files?.detail?.length;
            if (!hasThumb) requiredErrors.push('썸네일 이미지');
            if (!hasDetail) requiredErrors.push('상세 이미지');
            if (requiredErrors.length > 0) {
                const message = `필수 항목을 확인해 주세요: ${requiredErrors.join(', ')}`;
                return res.status(400).json({
                    message,
                    error: {
                        code: 'REQUIRED_PRODUCT_FIELDS',
                        title: '필수 상품 정보가 입력되지 않았습니다.',
                        cause: message,
                        action: '표시된 필수 항목을 입력한 뒤 다시 저장해 주세요.',
                    },
                });
            }
        }

        await connection.beginTransaction();
        const statusCode = isDraft ? 'DRAFT' : (toNullableText(payload.statusCode) || 'ON_SALE');
        const [statusRows] = await connection.query(
            'SELECT ps_id FROM product_status WHERE status_code = ? LIMIT 1',
            [statusCode]
        );
        if (statusRows.length === 0) {
            await connection.rollback();
            return res.status(400).json({ message: '선택한 판매 상태를 찾을 수 없습니다.' });
        }

        await connection.query(
            `UPDATE products SET
                p_code = ?, p_name = ?, category_id = ?, brand_name = ?, manufacturer = ?,
                p_status = ?, p_view_yn = ?, p_original_price = ?, p_price = ?,
                p_address = ?, return_address = ?, rocket_growth_yn = ?,
                last_update_date = NOW()
             WHERE p_id = ?`,
            [
                toNullableText(payload.pCode) || currentRows[0].p_code,
                toNullableText(payload.productName),
                categoryId,
                toNullableText(payload.brandName),
                toNullableText(payload.manufacturer),
                statusRows[0].ps_id,
                isDraft ? 'N' : (payload.viewYn === 'Y' ? 'Y' : 'N'),
                originalPrice,
                sellingPrice,
                toNullableText(payload.shippingAddress),
                toNullableText(payload.returnAddress),
                payload.rocketGrowthYn === 'Y' ? 'Y' : 'N',
                productId,
            ]
        );

        const imageIds = retainedImages
            .map((image) => Number(image.imgId))
            .filter((id) => Number.isInteger(id) && id > 0);
        if (imageIds.length > 0) {
            const placeholders = imageIds.map(() => '?').join(', ');
            await connection.query(
                `DELETE FROM product_images WHERE p_id = ? AND img_id NOT IN (${placeholders})`,
                [productId, ...imageIds]
            );
        } else {
            await connection.query('DELETE FROM product_images WHERE p_id = ?', [productId]);
        }
        for (const image of retainedImages) {
            const imgId = Number(image.imgId);
            if (Number.isInteger(imgId) && imgId > 0) {
                await connection.query(
                    'UPDATE product_images SET sort_order = ? WHERE p_id = ? AND img_id = ?',
                    [Number(image.sortOrder) || 0, productId, imgId]
                );
            }
        }
        const imageGroups = [
            ['THUMB', req.files?.thumb || []],
            ['MAIN', req.files?.main || []],
            ['SUB', req.files?.sub || []],
            ['DETAIL', req.files?.detail || []],
        ];
        for (const [imageType, files] of imageGroups) {
            const currentCount = retainedImages.filter((image) => image.imageType === imageType).length;
            for (let index = 0; index < files.length; index += 1) {
                const file = files[index];
                await connection.query(
                    `INSERT INTO product_images (
                        img_name, img_server_name, img_path, p_id, image_type, sort_order
                    ) VALUES (?, ?, ?, ?, ?, ?)`,
                    [
                        file.originalname,
                        file.filename,
                        `/public/images/product/${imageType.toLowerCase()}/`,
                        productId,
                        imageType,
                        currentCount + index,
                    ]
                );
            }
        }

        const options = Array.isArray(payload.options) ? payload.options : [];
        await saveUpdatedProductOptions(
            connection,
            productId,
            options,
            stockQty,
            toNullableText(payload.pCode) || currentRows[0].p_code
        );

        await connection.query('DELETE FROM product_discount WHERE p_id = ?', [productId]);
        const discounts = [
            ['SALE', payload.normalDiscount, payload.normalStartAt, payload.normalEndAt, payload.normalSaleActive],
            ['SPECIAL', payload.flashDiscount, payload.flashStartAt, payload.flashEndAt, payload.flashSaleActive],
        ];
        for (const [discountType, price, startAt, endAt, active] of discounts) {
            if (active === 'Y' && price !== '' && startAt && endAt) {
                await connection.query(
                    `INSERT INTO product_discount (
                        p_id, discount_type, discount_price, start_at, end_at, active_yn
                    ) VALUES (?, ?, ?, ?, ?, 'Y')`,
                    [productId, discountType, toNullableNumber(price) ?? 0, startAt, endAt]
                );
            }
        }

        await connection.query('DELETE FROM product_info WHERE p_id = ?', [productId]);
        const notices = Array.isArray(payload.notices) ? payload.notices : [];
        for (let index = 0; index < notices.length; index += 1) {
            const notice = notices[index];
            if (toNullableText(notice.title) || toNullableText(notice.content)) {
                await connection.query(
                    'INSERT INTO product_info (p_id, pi_name, pi_desc, sort_order) VALUES (?, ?, ?, ?)',
                    [productId, toNullableText(notice.title), toNullableText(notice.content), index]
                );
            }
        }

        await connection.query('DELETE FROM product_filter WHERE p_id = ?', [productId]);
        const filters = Array.isArray(payload.filters) ? payload.filters : [];
        await saveProductFilters(connection, categoryId, productId, filters);

        await connection.commit();
        return res.json({
            message: isDraft ? '상품 수정 내용이 임시저장되었습니다.' : '상품 정보가 수정되었습니다.',
            p_id: productId,
            p_code: toNullableText(payload.pCode) || currentRows[0].p_code,
        });
    } catch (error) {
        await connection.rollback();
        console.error(`상품 수정 실패 (상품번호: ${productId})`, error);
        return respondWithProductSaveError(res, error, '상품 정보를 수정하지 못했습니다.');
    } finally {
        connection.release();
    }
};