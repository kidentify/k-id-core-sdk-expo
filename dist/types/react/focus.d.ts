/** Where a successful code refresh sends focus. On the web, to the new code when focus was still on the refresh
 * button. Native can't tell where the screen reader is, so it only announces the new code. */
export declare function refreshedCodeFocus(where: {
    web: true;
    focusOnButton: boolean;
} | {
    web: false;
}): 'focus' | 'announce';
