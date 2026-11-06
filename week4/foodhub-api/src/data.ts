
// ============================================================
// 1. INTERFACES (DATA STRUCTURE DEFINITIONS)
// ============================================================

// An interface defines the structure that an object must follow.
//
// Any Restaurant object must contain:
// - id: number
// - name: string
// - area: string
//
// Example:
// {
//     id: 1,
//     name: 'Num Banh Chok Corner',
//     area: 'Daun Penh'
// }

export interface Restaurant {
    id: number;
    name: string;
    area: string;
}


// Defines the structure of an Order object.
//
// Every Order must contain:
// - id: unique order identifier (string)
// - restaurantId: identifies which restaurant receives the order
// - items: list of food items ordered
// - status: current order status
//
// Example:
// {
//     id: 'order-001',
//     restaurantId: 2,
//     items: ['Lok Lak', 'Iced Coffee'],
//     status: 'PLACED'
// }

export interface Order {
    id: string;
    restaurantId: number;
    items: string[];
    status: string;
}


// ============================================================
// 2. RESTAURANTS (IN-MEMORY DATA)
// ============================================================

// Creates an array containing restaurant information.
//
// Restaurant[] means this array can only contain objects
// that follow the Restaurant interface.
//
// This is sample data used by the application for now.
//
// Other files can import RESTAURANTS to:
// - Display the restaurant list.
// - Check whether a restaurant exists.
// - Retrieve restaurant information.
//
// Example:
// import { RESTAURANTS } from './data.js';

export const RESTAURANTS: Restaurant[] = [

    {
        id: 1,
        name: 'Num Banh Chok Corner',
        area: 'Daun Penh'
    },

    {
        id: 2,
        name: 'Lok Lak House',
        area: 'BKK1'
    },

    {
        id: 3,
        name: 'Amok Garden',
        area: 'Toul Kork'
    },

];


// ============================================================
// 3. ORDERS (IN-MEMORY STORAGE)
// ============================================================

// Creates a JavaScript Map to store orders.
//
// Map<string, Order> means:
// - Key: string (order ID)
// - Value: Order object
//
// Structure:
//
// order ID -> order object
//
// Example:
//
// "order-001" -> {
//     id: "order-001",
//     restaurantId: 2,
//     items: ["Lok Lak"],
//     status: "PLACED"
// }
//
// Why use Map?
// - Quickly find an order using its ID.
// - Add new orders using .set().
// - Retrieve orders using .get().
// - Check whether an order exists using .has().
//
// The OrdersController uses this Map when creating orders.
//
// IMPORTANT:
// This is stored in RAM (application memory).
// Restarting the server will erase these orders.

export const ORDERS = new Map<string, Order>();


// ============================================================
// 4. IDEMPOTENCY (PREVENT DUPLICATE REQUESTS)
// ============================================================

// Creates a Map to remember which request key created which order.
//
// Map<string, string> means:
// - Key: idempotency key
// - Value: order ID
//
// Structure:
//
// idempotency key -> order ID
//
// Example:
//
// "abc-123" -> "order-001"
//
// How does it work?
//
// 1. Client sends a POST request with:
//    Idempotency-Key: abc-123
//
// 2. OrdersController checks whether "abc-123" exists.
//
// 3. If it exists:
//    Return the previously created order.
//
// 4. If it does not exist:
//    Create a new order and save the relationship.
//
// This prevents accidental duplicate order creation
// when a client retries the same request.
//
// The OrdersController uses this Map.
//
// IMPORTANT:
// These keys are also stored only in application memory.

export const IDEMPOTENCY = new Map<string, string>();


// ============================================================
// 5. SESSIONS (USER SESSION STORAGE)
// ============================================================

// Creates a Map to associate session IDs with usernames.
//
// Map<string, string> means:
// - Key: session ID
// - Value: username
//
// Structure:
//
// session ID -> username
//
// Example:
//
// "session-abc" -> "rainy"
//
// How might this be used?
//
// 1. A user logs into the application.
// 2. The backend creates a session ID.
// 3. The backend stores the session ID and username here.
// 4. The client sends the session ID with later requests.
// 5. The backend looks up the session to identify the user.
//
// This allows the application to remember which user
// is making a request without asking them to log in again.
//
// IMPORTANT:
// SESSIONS is defined here for shared use by authentication
// or session-related controllers.
//
// It is not used by the OrdersController shown earlier.
//
// Session information will also disappear when the server
// restarts because it is stored in memory.

export const SESSIONS = new Map<string, string>();


// export interface Restaurant { id: number; name: string; area: string }
// export interface Order { id: string; restaurantId: number; items: string[]; status: string }

// export const RESTAURANTS: Restaurant[] = [
//     { id: 1, name: 'Num Banh Chok Corner', area: 'Daun Penh' },
//     { id: 2, name: 'Lok Lak House', area: 'BKK1' },
//     { id: 3, name: 'Amok Garden', area: 'Toul Kork' },
// ];
// export const ORDERS = new Map<string, Order>();        // order id -> order
// export const IDEMPOTENCY = new Map<string, string>();  // idempotency key -> order id
// export const SESSIONS = new Map<string, string>();     // session id -> username
