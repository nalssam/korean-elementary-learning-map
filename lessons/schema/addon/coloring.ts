// 컬러링 도안의 몸. 차시 명세의 assets.coloring(ready) 에서 title·print 를 뺀 것과 같다 (그 둘은 겉에 있다).
import { z } from 'zod';
import { FactRefs, MediaRef, Text } from '../common.ts';
import type { AddonSpec } from '../addon.ts';

const body = z.strictObject({ media: MediaRef, look_for: z.array(Text).default([]), facts: FactRefs });
export const coloring = { body, teacher: [], notProse: [], sheets: () => ({ main: 1 }), format: () => '' } satisfies AddonSpec<z.infer<typeof body>>;
