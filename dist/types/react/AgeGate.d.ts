import type { ReactNode } from 'react';
/** Compound slots. Each just renders its children; <KidAgeGate> picks the one matching the status. */
export declare function KidAgeGatePending({ children }: {
    children?: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
export declare function KidAgeGateProhibited({ children }: {
    children?: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
export declare function KidAgeGateFail({ children }: {
    children?: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
export declare function KidAgeGatePass({ children }: {
    children?: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
export declare function KidAgeGateError({ children }: {
    children?: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
export declare function KidAgeGate({ children }: {
    children?: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
