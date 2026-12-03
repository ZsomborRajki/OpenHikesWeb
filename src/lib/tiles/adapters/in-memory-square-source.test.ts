import { describeSquareSource } from '../square-source.contract.ts';
import { InMemorySquareSource } from './in-memory-square-source.ts';

describeSquareSource('InMemorySquareSource', (squares) => new InMemorySquareSource(squares));
