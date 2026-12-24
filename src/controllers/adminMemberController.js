const db = require('../config/db');

const STATUS_MAP = {
    normal: 'ACTIVE',
    active: 'ACTIVE',
    dormant: 'DORMANT',
    restricted: 'RESTRICTED',
    paused: 'SUSPENDED',
};

const parseMemberIds = (body = {}) => {
    const ids = body.memberIds ?? body.m_ids ?? body.uid ?? [];
    return [...new Set((Array.isArray(ids) ? ids : [ids])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0))];
};

const escapeCsv = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;

exports.getMember = async (_req, res) => {
    try {
        const [[total]] = await db.query(
            "SELECT COUNT(*) AS count FROM customer WHERE withdrawn_at IS NULL"
        );
        const [[today]] = await db.query(
            "SELECT COUNT(*) AS count FROM customer WHERE DATE(joined_at) = CURDATE()"
        );
        const [[active]] = await db.query(
            `SELECT COUNT(*) AS count
             FROM customer c
             INNER JOIN user_status us ON us.status_id = c.status_id
             WHERE c.withdrawn_at IS NULL AND us.status_code = 'ACTIVE'`
        );
        const [[needManage]] = await db.query(
            `SELECT COUNT(*) AS count
             FROM customer c
             INNER JOIN user_status us ON us.status_id = c.status_id
             WHERE c.withdrawn_at IS NULL AND us.status_code IN ('DORMANT', 'RESTRICTED', 'SUSPENDED')`
        );

        return res.json({
            totalMember: total.count,
            todayNewMember: today.count,
            activeMember: active.count,
            needManageMember: needManage.count,
        });
    } catch (error) {
        console.error('회원 통계 조회 실패', error);
        return res.status(500).json({ message: '회원 통계를 불러오지 못했습니다.' });
    }
};

const memberFilters = (query) => {
    const conditions = ['c.withdrawn_at IS NULL'];
    const params = [];

    if (typeof query.search_text === 'string' && query.search_text.trim()) {
        const keyword = `%${query.search_text.trim()}%`;
        conditions.push('(c.user_name LIKE ? OR c.email LIKE ? OR CAST(c.uid AS CHAR) LIKE ?)');
        params.push(keyword, keyword, keyword);
    }

    if (typeof query.level === 'string' && query.level) {
        conditions.push('LOWER(ug.grade_code) = LOWER(?)');
        params.push(query.level);
    }

    if (typeof query.joinPeriod === 'string' && query.joinPeriod) {
        const days = Number(query.joinPeriod);
        if (Number.isInteger(days) && days > 0) {
            conditions.push('c.joined_at >= DATE_SUB(NOW(), INTERVAL ? DAY)');
            params.push(days);
        }
    }

    const statuses = (Array.isArray(query.status) ? query.status : [query.status])
        .filter((value) => value !== undefined && value !== null)
        .flatMap((value) => String(value).split(','))
        .map((value) => value.trim())
        .filter(Boolean)
        .map((value) => STATUS_MAP[value] ?? value.toUpperCase());

    if (statuses.length > 0) {
        conditions.push(`us.status_code IN (${statuses.map(() => '?').join(',')})`);
        params.push(...statuses);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const orderClause = query.sort === 'level_desc'
        ? 'ORDER BY ug.grade_id DESC, c.uid DESC'
        : 'ORDER BY c.joined_at DESC, c.uid DESC';

    return { whereClause, orderClause, params };
};

exports.getMemberList = async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100000, Math.max(1, parseInt(req.query.pageSize, 10) || 5));
    const offset = (page - 1) * limit;
    const { whereClause, orderClause, params } = memberFilters(req.query);
    try {
        const [rows] = await db.query(
            `SELECT c.uid AS memberId,
                    c.user_name AS name,
                    c.email,
                    ug.grade_code AS level,
                    ug.grade_name AS levelName,
                    c.joined_at AS joinDate,
                    c.last_login_at AS lastLogin,
                    us.status_code AS status,
                    us.status_name AS statusName,
                    (SELECT COUNT(*) FROM product_order po WHERE po.uid = c.uid) AS orderCount
             FROM customer c
             INNER JOIN user_status us ON us.status_id = c.status_id
             INNER JOIN user_grade ug ON ug.grade_id = c.grade_id
             ${whereClause}
             ${orderClause}
             LIMIT ? OFFSET ?`,
            [...params, limit, offset]
        );
        const [[countRow]] = await db.query(
            `SELECT COUNT(*) AS count
             FROM customer c
             INNER JOIN user_status us ON us.status_id = c.status_id
             INNER JOIN user_grade ug ON ug.grade_id = c.grade_id
             ${whereClause}`,
            params
        );

        return res.json({
            ListData: rows,
            memberList: rows,
            pagination: {
                totalCount: countRow.count,
                page,
                limit,
                totalPage: Math.ceil(countRow.count / limit),
            },
        });
    } catch (error) {
        console.error('회원 목록 조회 실패', error);
        return res.status(500).json({ message: '회원 목록을 불러오지 못했습니다.' });
    }
};

exports.getMemberDetail = async (req, res) => {
    const uid = Number(req.params.m_id);
    if (!Number.isInteger(uid) || uid <= 0) {
        return res.status(400).json({ message: '올바른 회원번호가 필요합니다.' });
    }

    try {
        const [memberRows] = await db.query(
            `SELECT c.uid AS memberId, c.email, c.user_name AS name,
                    ug.grade_code AS level, ug.grade_name AS levelName,
                    c.joined_at AS joinDate, c.last_login_at AS lastLogin,
                    c.password_changed_at AS passwordChangedAt,
                    c.tel_no AS telNo, c.profile_image AS profileImage,
                    c.admin_yn AS adminYn, c.referral_path AS referralPath,
                    us.status_code AS status, us.status_name AS statusName,
                    c.blacklist_yn AS blacklistYn
             FROM customer c
             INNER JOIN user_status us ON us.status_id = c.status_id
             INNER JOIN user_grade ug ON ug.grade_id = c.grade_id
             WHERE c.uid = ?`,
            [uid]
        );
        if (memberRows.length === 0) {
            return res.status(404).json({ message: '회원을 찾을 수 없습니다.' });
        }

        const [orders] = await db.query(
            `SELECT po.order_id, po.order_no, po.total_amount AS paymentAmount,
                    po.order_status AS status,
                    (SELECT oi.product_name FROM order_item oi WHERE oi.order_id = po.order_id LIMIT 1) AS productName,
                    po.created_at
             FROM product_order po
             WHERE po.uid = ?
             ORDER BY po.created_at DESC
             LIMIT 5`,
            [uid]
        );
        const [[reviewRow]] = await db.query(
            `SELECT COUNT(*) AS count
             FROM review r
             INNER JOIN order_item oi ON oi.order_item_id = r.order_item_id
             INNER JOIN product_order po ON po.order_id = oi.order_id
             WHERE po.uid = ?`,
            [uid]
        );
        const [[wishRow]] = await db.query(
            'SELECT COUNT(*) AS count FROM wishlist WHERE uid = ?',
            [uid]
        );
        const [addressRows] = await db.query(
            `SELECT address_label, recipient_name, recipient_phone, postal_code,
                    CONCAT(address_line1, ' ', COALESCE(address_line2, '')) AS address,
                    delivery_request
             FROM user_address
             WHERE uid = ? AND is_default = 1
             LIMIT 1`,
            [uid]
        );
        const [[orderRow]] = await db.query(
            'SELECT COUNT(*) AS count FROM product_order WHERE uid = ?',
            [uid]
        );
        const [statusHistory] = await db.query(
            `SELECT ush.history_id, ush.reason, ush.created_at,
                    before_status.status_name AS beforeStatusName,
                    after_status.status_name AS afterStatusName,
                    before_grade.grade_name AS beforeGradeName,
                    after_grade.grade_name AS afterGradeName,
                    ush.before_blacklist_yn, ush.after_blacklist_yn
             FROM user_status_history ush
             LEFT JOIN user_status before_status ON before_status.status_id = ush.before_status_id
             LEFT JOIN user_status after_status ON after_status.status_id = ush.after_status_id
             LEFT JOIN user_grade before_grade ON before_grade.grade_id = ush.before_grade_id
             LEFT JOIN user_grade after_grade ON after_grade.grade_id = ush.after_grade_id
             WHERE ush.uid = ?
             ORDER BY ush.created_at DESC
             LIMIT 10`,
            [uid]
        );
        const [adminNotes] = await db.query(
            `SELECT note_id, note_type, content, created_at
             FROM member_admin_note
             WHERE uid = ?
             ORDER BY created_at DESC
             LIMIT 10`,
            [uid]
        );

        return res.json({
            member: {
                ...memberRows[0],
                recent_orders: orders,
                order_count: orderRow.count,
                review_count: reviewRow.count,
                wish_count: wishRow.count,
                inquiry_count: 0,
                address: addressRows[0]?.address || '-',
                address_detail: addressRows[0] || null,
                status_history: statusHistory,
                admin_notes: adminNotes,
            },
        });
    } catch (error) {
        console.error('회원 상세 조회 실패', error);
        return res.status(500).json({ message: '회원 상세 정보를 불러오지 못했습니다.' });
    }
};

exports.updateMemberStatuses = async (req, res) => {
    const memberIds = parseMemberIds(req.body);
    if (memberIds.length === 0) {
        return res.status(400).json({ message: '변경할 회원을 선택해 주세요.' });
    }

    const statusCode = String(req.body.status || '').trim().toUpperCase();
    const mappedStatusCode = STATUS_MAP[String(req.body.status || '').toLowerCase()] || statusCode;
    if (!['ACTIVE', 'DORMANT', 'RESTRICTED', 'SUSPENDED'].includes(mappedStatusCode)) {
        return res.status(400).json({ message: '올바른 회원 상태를 선택해 주세요.' });
    }

    try {
        const [[statusRow]] = await db.query(
            'SELECT status_id FROM user_status WHERE status_code = ?',
            [mappedStatusCode]
        );
        if (!statusRow) {
            return res.status(400).json({ message: '회원 상태를 찾을 수 없습니다.' });
        }

        let updatedCount = 0;
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            for (const uid of memberIds) {
                const [beforeRows] = await connection.query(
                    'SELECT status_id, grade_id, blacklist_yn FROM customer WHERE uid = ? AND withdrawn_at IS NULL FOR UPDATE',
                    [uid]
                );
                if (beforeRows.length === 0) continue;
                const before = beforeRows[0];
                const blacklist = mappedStatusCode === 'ACTIVE' ? 'N'
                    : mappedStatusCode === 'RESTRICTED' ? 'Y' : before.blacklist_yn;
                if (before.status_id === statusRow.status_id && before.blacklist_yn === blacklist) continue;
                updatedCount++;
                await connection.query(
                    'UPDATE customer SET status_id = ?, blacklist_yn = ? WHERE uid = ?',
                    [statusRow.status_id, blacklist, uid]
                );
                await connection.query(
                    `INSERT INTO user_status_history
                     (uid, admin_id, before_status_id, after_status_id, before_grade_id, after_grade_id,
                      reason, before_blacklist_yn, after_blacklist_yn)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        uid,
                        req.auth.uid,
                        before.status_id,
                        statusRow.status_id,
                        before.grade_id,
                        before.grade_id,
                        req.body.status_reason || '',
                        before.blacklist_yn,
                        blacklist,
                    ]
                );
            }
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }

        return res.json({ updatedCount });
    } catch (error) {
        console.error('회원 상태 변경 실패', error);
        return res.status(500).json({ message: '회원 상태를 변경하지 못했습니다.' });
    }
};

exports.deleteMembers = async (req, res) => {
    const memberIds = parseMemberIds(req.body);
    if (memberIds.length === 0) {
        return res.status(400).json({ message: '삭제할 회원을 선택해 주세요.' });
    }

    try {
        const [[withdrawn]] = await db.query(
            'SELECT status_id FROM user_status WHERE status_code = ?',
            ['WITHDRAWN']
        );
        if (!withdrawn) {
            return res.status(500).json({ message: '탈퇴 상태 설정을 찾을 수 없습니다.' });
        }
        const [result] = await db.query(
            `UPDATE customer
             SET withdrawn_at = NOW(),
                 status_id = ?
             WHERE withdrawn_at IS NULL AND uid IN (${memberIds.map(() => '?').join(',')})`,
            [withdrawn.status_id, ...memberIds]
        );
        return res.json({ deletedCount: result.affectedRows });
    } catch (error) {
        console.error('회원 삭제 실패', error);
        return res.status(500).json({ message: '선택한 회원을 삭제하지 못했습니다.' });
    }
};

exports.exportMembers = async (req, res) => {
    const { whereClause, orderClause, params } = memberFilters(req.query);
    try {
        const [rows] = await db.query(
            `SELECT c.uid AS '회원번호', c.user_name AS '회원명', c.email AS '이메일',
                    ug.grade_name AS '회원등급',
                    DATE_FORMAT(c.joined_at, '%Y-%m-%d') AS '가입일',
                    DATE_FORMAT(c.last_login_at, '%Y-%m-%d') AS '최근접속',
                    (SELECT COUNT(*) FROM product_order po WHERE po.uid = c.uid) AS '주문수',
                    us.status_name AS '상태'
             FROM customer c
             INNER JOIN user_status us ON us.status_id = c.status_id
             INNER JOIN user_grade ug ON ug.grade_id = c.grade_id
             ${whereClause}
             ${orderClause}`,
            params
        );

        const headers = ['회원번호', '회원명', '이메일', '회원등급', '가입일', '최근접속', '주문수', '상태'];
        const csvRows = rows.map((row) => headers.map((header) => escapeCsv(row[header])).join(','));
        const csv = '\uFEFF' + [headers.map(escapeCsv).join(','), ...csvRows].join('\r\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="members-${new Date().toISOString().slice(0, 10)}.csv"`);
        return res.send(csv);
    } catch (error) {
        console.error('회원 엑셀 내보내기 실패', error);
        return res.status(500).json({ message: '전체 회원정보를 내보내지 못했습니다.' });
    }
};
