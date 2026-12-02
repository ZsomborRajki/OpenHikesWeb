import { describeSharedHikeSource } from '../shared-hike-source.contract.ts';
import { InMemorySharedHikeSource } from './in-memory-shared-hike-source.ts';

describeSharedHikeSource(
	'InMemorySharedHikeSource',
	(documents) => new InMemorySharedHikeSource(documents)
);
