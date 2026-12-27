import { describeLibrary } from '../hike-library.contract.ts';
import { InMemoryHikeLibrary } from './in-memory-hike-library.ts';
describeLibrary('In-memory library', () => new InMemoryHikeLibrary());
