// 작은 부품 시험용 사이트. 저장소의 astro.config.mjs 를 그대로 쓰고, 만든 것을 .cache/ 아래에 두게만 한다 (tests/site/parts.test.ts).
import { fileURLToPath } from 'node:url';
import config from '../../../../astro.config.mjs';

const cache = fileURLToPath(new URL('../../../../.cache/tests/parts-cache/', import.meta.url));
export default { ...config, cacheDir: cache, vite: { ...config.vite, cacheDir: cache + 'vite' } };
