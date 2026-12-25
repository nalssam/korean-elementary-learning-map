// [시제품의 대역] 방탈출
import { z } from 'zod';
import { FactRefs, MediaRef, PassageRef, QuizRef, Slug, Text } from '../common.ts';
import { QuizItem } from '../lesson.ts';
import type { AddonSpec } from '../addon.ts';

const so = z.strictObject;
const body = so({
  rooms: z.array(so({ room: Slug, story: Text, media: MediaRef.optional(), passage: PassageRef.optional(), facts: FactRefs, locks: z.array(z.union([so({ quiz: QuizRef }), QuizItem])).min(1) })).min(1),
});
export const escape = { body, teacher: [], notProse: ['room', 'type'], format: (b) => `방 ${b.rooms.length}개` } satisfies AddonSpec<z.infer<typeof body>>;
