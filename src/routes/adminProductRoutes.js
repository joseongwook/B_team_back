const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const adminProductController = require('../controllers/adminProductController');
const { authenticateToken, requireAdmin } = require('../middleware/authenticateToken');

const imageDirectories = {
    thumb: path.join(__dirname, '../../public/images/product/thumb'),
    main: path.join(__dirname, '../../public/images/product/main'),
    sub: path.join(__dirname, '../../public/images/product/sub'),
    detail: path.join(__dirname, '../../public/images/product/detail'),
};

const storage = multer.diskStorage({
    destination: (_req, file, callback) => {
        const imageDirectory = imageDirectories[file.fieldname];
        if (!imageDirectory) {
            callback(new Error('알 수 없는 상품 이미지 유형입니다.'));
            return;
        }
        fs.mkdir(imageDirectory, { recursive: true }, (error) => {
            callback(error, imageDirectory);
        });
    },
    filename: (_req, file, callback) => {
        const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`;
        callback(null, uniqueName);
    },
});

const upload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, callback) => {
        const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        callback(allowed.includes(file.mimetype) ? null : new Error('지원하지 않는 이미지 형식입니다.'), allowed.includes(file.mimetype));
    },
});

const uploadProductImages = (req, res, next) => {
    upload.fields([
        { name: 'thumb', maxCount: 1 },
        { name: 'main', maxCount: 1 },
        { name: 'sub', maxCount: 10 },
        { name: 'detail', maxCount: 10 },
    ])(req, res, (error) => {
        if (!error) return next();

        console.error('상품 이미지 업로드 실패', error);
        const isSizeLimit = error.code === 'LIMIT_FILE_SIZE';
        const isFileLimit = error.code === 'LIMIT_UNEXPECTED_FILE';
        const reason = {
            code: isSizeLimit ? 'IMAGE_TOO_LARGE' : (isFileLimit ? 'IMAGE_COUNT_EXCEEDED' : 'INVALID_IMAGE'),
            title: isSizeLimit ? '이미지 용량이 너무 큽니다.' : (isFileLimit ? '이미지 개수가 제한을 초과했습니다.' : '이미지 업로드에 실패했습니다.'),
            cause: isSizeLimit
                ? '이미지 한 장의 용량이 10MB 제한을 초과했습니다.'
                : (isFileLimit ? '이미지 유형별 허용 개수를 초과했습니다.' : '지원하지 않는 이미지 형식이거나 파일을 읽지 못했습니다.'),
            action: isSizeLimit
                ? '10MB 이하의 이미지 파일을 사용해 주세요.'
                : (isFileLimit ? '썸네일은 1장, 서브/상세 이미지는 각 최대 10장까지 선택해 주세요.' : 'JPG, PNG, WEBP, GIF 형식의 이미지를 다시 선택해 주세요.'),
        };
        return res.status(400).json({
            message: reason.title,
            error: reason,
        });
    });
};

router.use(authenticateToken, requireAdmin);

router.get('/getData', adminProductController.getProduct);
router.get('/searchList',adminProductController.getProductList)
router.get('/categories', adminProductController.getCategories);
router.get('/filters/:category_id', adminProductController.getCategoryFilters);
router.get('/detail/:p_id', adminProductController.getProductDetail);
router.delete('/deleteData',adminProductController.deleteProduct);
router.put('/bulkStatusUpdate', adminProductController.updateProductStatuses);
router.post(
    '/createData',
    uploadProductImages,
    adminProductController.createProduct
);
router.put(
    '/updateData/:p_id',
    uploadProductImages,
    adminProductController.updateProduct
);
module.exports = router;