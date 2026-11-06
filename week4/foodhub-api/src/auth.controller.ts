
import {
    Controller,
    Get,
    Post,
    Query,
    Req,
    Res,
    UnauthorizedException,
} from '@nestjs/common';

import type { Request, Response } from 'express';

import { randomBytes } from 'node:crypto';

import { SESSIONS } from './data.js';

// All routes in this controller start with /v1.
//
// For example:
// @Post('login') -> POST /v1/login
// @Get('me')     -> GET  /v1/me
@Controller('v1')
export class AuthController {

    // ==========================================
    // POST /v1/login
    // ==========================================
    //
    // Logs in a user by creating a session.
    //
    // This example is simplified:
    // It accepts a username directly from the query string.
    // A real authentication system must verify credentials
    // (such as a password) before creating a session.
    //
    // @Query('username'):
    // Reads the username from the URL query parameters.
    //
    // Example:
    // POST /v1/login?username=rainy
    //
    // @Res({ passthrough: true }):
    // Gives us access to the Express response so we can
    // set a cookie, while allowing NestJS to handle the
    // returned JSON response normally.
    @Post('login')
    login(
        @Query('username') username: string,
        @Res({ passthrough: true }) res: Response,
    ) {

        // Generate 32 cryptographically secure random bytes.
        //
        // 32 bytes = 256 bits of randomness.
        //
        // base64url converts those bytes into a URL-safe string.
        // This string becomes the session ID (sid).
        //
        // The session ID should be difficult for someone else
        // to guess or reproduce.
        const sid = randomBytes(32).toString('base64url');

        // Store the session in our shared SESSIONS Map.
        //
        // Key   = session ID
        // Value = username
        //
        // Example:
        // SESSIONS.set('random-session-id', 'rainy');
        //
        // This allows the server to look up the username
        // when the same client sends the session ID later.
        SESSIONS.set(sid, username);

        // Send the session ID to the client using an HTTP cookie.
        //
        // Cookie name: sid
        // Cookie value: the generated session ID.
        //
        // httpOnly: true
        // JavaScript running in the browser cannot read this cookie.
        // This helps reduce the risk of session theft through XSS.
        //
        // sameSite: 'lax'
        // Restricts some cross-site cookie sending.
        // This provides a degree of protection against CSRF.
        //
        // secure: true should be enabled when serving over HTTPS.
        // In production, configure this according to your deployment.
        res.cookie('sid', sid, {
            httpOnly: true,
            sameSite: 'lax',
            // secure: true, // Enable when using HTTPS.
        });

        // Return a JSON response to the client.
        //
        // The actual session ID is not included in the response body.
        // The browser receives it through the Set-Cookie header.
        return { ok: true };
    }

    // ==========================================
    // GET /v1/me
    // ==========================================
    //
    // Returns the username of the currently logged-in user.
    //
    // The browser should automatically send the sid cookie
    // with this request when cookie rules permit it.
    //
    // @Req():
    // Gives us access to the incoming HTTP request.
    //
    // req.cookies:
    // Contains cookies parsed from the incoming request.
    // This requires cookie-parser middleware to be configured.
    @Get('me')
    me(@Req() req: Request) {

        // Read the session ID from the sid cookie.
        //
        // Example:
        // req.cookies.sid = 'random-session-id'
        //
        // Use that ID to look up the associated username
        // in the SESSIONS Map.
        //
        // If the cookie does not exist, its value will be undefined.
        const username = SESSIONS.get(req.cookies?.sid);

        // If no username is found, the session is missing or invalid.
        //
        // Throwing UnauthorizedException makes NestJS return:
        //
        // HTTP 401 Unauthorized
        // {
        //   "message": "not logged in",
        //   "statusCode": 401
        // }
        if (!username) {
            throw new UnauthorizedException('not logged in');
        }

        // A valid session was found.
        // Return the username associated with that session.
        return { username };
    }
}


// import { Controller, Get, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
// import type { Request, Response } from 'express';
// import { randomBytes } from 'node:crypto';
// import { SESSIONS } from './data.js';

// @Controller('v1')
// export class AuthController {
//     @Post('login')
//     login(@Query('username') username: string, @Res({ passthrough: true }) res: Response) {
//         const sid = randomBytes(32).toString('base64url');
//         SESSIONS.set(sid, username);
//         res.cookie('sid', sid, { httpOnly: true, sameSite: 'lax' }); // add secure: true behind HTTPS
//         return { ok: true };
//     }

//     @Get('me')
//     me(@Req() req: Request) {
//         const username = SESSIONS.get(req.cookies?.sid);
//         if (!username) throw new UnauthorizedException('not logged in');
//         return { username };
//     }
// }
