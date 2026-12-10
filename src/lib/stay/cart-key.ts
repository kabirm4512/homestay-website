/** Where a stay's cart is kept on the device (shared by the server pages and the browser). */
export const cartKey = (bookingId: string) => `savera_cart_${bookingId}`;
