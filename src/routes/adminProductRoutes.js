const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const adminProductController = require('../controllers/adminProductController');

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

router.get('/getData', adminProductController.getProduct);
router.get('/searchList',adminProductController.getProductList)
router.get('/categories', adminProductController.getCategories);
router.get('/detail/:p_id', adminProductController.getProductDetail);
router.delete('/deleteData',adminProductController.deleteProduct);
router.post(
    '/createData',
    upload.fields([
        { name: 'thumb', maxCount: 1 },
        { name: 'main', maxCount: 1 },
        { name: 'sub', maxCount: 10 },
        { name: 'detail', maxCount: 10 },
    ]),
    adminProductController.createProduct
);
router.put(
    '/updateData/:p_id',
    upload.fields([
        { name: 'thumb', maxCount: 1 },
        { name: 'main', maxCount: 1 },
        { name: 'sub', maxCount: 10 },
        { name: 'detail', maxCount: 10 },
    ]),
    adminProductController.updateProduct
);
module.exports = router;