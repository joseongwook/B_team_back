# B_team_back
비팀 백엔드

서버세팅
### `npm init -y` 초기화
### `npm install express mysql2 dotenv cors multer bcryptjs jsonwebtoken` 서버, DB, 파일 업로드, bcrypt 비밀번호 해시, JWT 인증
### `npm install -D nodemon` nodemon

`.env`에 충분히 긴 임의 문자열을 `JWT_SECRET`으로 설정하세요. 기존 `SESSION_SECRET`은 전환 기간 동안만 대체값으로 사용할 수 있습니다. 로그인 시 발급되는 JWT는 프론트엔드의 `localStorage`에 저장되고 API 요청의 `Authorization: Bearer` 헤더로 전달됩니다. 기존 `password` 컬럼에 평문 비밀번호가 남아 있는 계정은 다음 로그인 성공 시 bcrypt 해시로 자동 전환됩니다.

서버테스트
### `npm run dev`

서버확인
http://localhost:5000/api/posts

빈 배열 출력시 정상 작동[]