export type QrRun = {
    x: number;
    y: number;
    length: number;
};
/** The QR code's dark modules as horizontal runs, so each run draws as one view. */
export declare function qrRuns(url: string): {
    cells: number;
    runs: QrRun[];
};
