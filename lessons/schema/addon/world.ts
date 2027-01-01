// [시제품의 대역] 탐험 게임
import { z } from 'zod';
import { FactRefs, MediaRef, QuizRef, Slug, Text } from '../common.ts';
import type { AddonSpec } from '../addon.ts';

const so = z.strictObject;
const body = so({ scene: Slug.optional(), missions: z.array(so({ say: Text, media: MediaRef.optional(), quiz: QuizRef.optional(), facts: FactRefs })).min(1) });
export const world = { body, teacher: [], notProse: ['scene'], scenes: (b) => (b.scene ? [b.scene] : []), format: (b) => `임무 ${b.missions.length}개` } satisfies AddonSpec<z.infer<typeof body>>;
