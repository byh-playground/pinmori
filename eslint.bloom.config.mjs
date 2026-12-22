import { bloomLint } from './tools/vendor/bloom-lint/preset.mjs';

// 기본 검사(no-hash-pin 포함)만 켠다. simulation/browser 프로필은
// 핀모리 모듈 경계 선언이 정리될 때 추가한다(미선언 프로필은 미검사다).
export default bloomLint({
    files: ['src/**/*.js', 'server/**/*.js'],
});
