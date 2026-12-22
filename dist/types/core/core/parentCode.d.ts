import type { ChallengeOtp } from '../client';
import type { ParentCode } from './types';
export declare function parentCodeOf(challenge: ChallengeOtp): ParentCode | null;
/** The QR code's dark modules, row by row, with no quiet zone. */
export declare function qrModules(url: string): boolean[][];
//# sourceMappingURL=parentCode.d.ts.map