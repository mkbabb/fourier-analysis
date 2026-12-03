export interface ViewTransform {
    cx: number;
    cy: number;
    scale: number;
    toScreen(x: number, y: number): [number, number];
    /**
     * The same mapping one axis at a time (it is separable): the screen x of a
     * drawing x and the screen y of a drawing y, with no pair allocated, for
     * the loops a frame runs over every point.
     */
    screenX(x: number): number;
    screenY(y: number): number;
}
