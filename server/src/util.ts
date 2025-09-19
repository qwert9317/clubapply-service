import axios from 'axios';
import * as crypto from 'crypto';
import Database from 'better-sqlite3';
import path from 'path';

require("dotenv").config();

const dbPath = path.join(__dirname, 'database.sqlite');
const db = new Database(dbPath);

db.prepare(`
  CREATE TABLE IF NOT EXISTS tokens (
    id TEXT PRIMARY KEY,
    accessToken TEXT,
    refreshToken TEXT,
    expiresAt INTEGER
  )
`).run();

interface TokenData {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
}

let tokenMap = new Map<string, [string, string, number]>();

const tutorialMsg = "This is a test message sent by a manager.";
const botName = "Bot";

const defaultWamArgs = ["rootMessageId", "broadcast", "isPrivate"];

async function getToken(channelId?: string): Promise<[string, string]> {
    // When channelId is undefined, use 'app' to indicate that it is an app token
    const id = channelId || 'app'

    const mapToken = tokenMap.get(id);
    const dbToken = db.prepare(`SELECT accessToken, refreshToken, expiresAt FROM tokens WHERE id = ?`).get(id) as TokenData | undefined;

    const currentTime = new Date().getTime() / 1000
    let oldRefreshToken;
    if (mapToken) {
        if (mapToken[2] - 60 > currentTime) {
            return [mapToken[0], mapToken[1]]
        }
        // token expired, refresh
        oldRefreshToken = mapToken[1]
    }
    if (dbToken) {
        if (dbToken.expiresAt - 60 > currentTime) {
            return [dbToken.accessToken, dbToken.refreshToken]
        }
        // token expired, refresh
        oldRefreshToken = dbToken.refreshToken
    }

    let accessToken: string, refreshToken: string, expiresAt: number;
    if (oldRefreshToken) {
        console.log("Token expired. Refreshing token.");
        [accessToken, refreshToken, expiresAt] = await requestRefreshToken(oldRefreshToken);
    } else {
        console.log("Token does not exists. Requesting new token.");
        [accessToken, refreshToken, expiresAt] = await requestIssueToken(channelId);
    }

    tokenMap.set(id, [accessToken, refreshToken, expiresAt]);
    db.prepare(`
        INSERT INTO tokens (id, accessToken, refreshToken, expiresAt)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET 
            accessToken = excluded.accessToken, 
            refreshToken = excluded.refreshToken, 
            expiresAt = excluded.expiresAt
    `).run(id, accessToken, refreshToken, expiresAt);
    return [accessToken, refreshToken]
}

async function requestIssueToken(channelId?: string): Promise<[string, string, number]> {
    let body = {
        method: 'issueToken',
        params: {
            secret: process.env.APP_SECRET,
            channelId: channelId
        }
    };

    const headers = {
        'Content-Type': 'application/json'
    };

    const response = await axios.put(process.env.APPSTORE_URL ?? '', body, { headers });

    const accessToken = response.data.result.accessToken;
    const refreshToken = response.data.result.refreshToken;
    const expiresAt = new Date().getTime() / 1000 + response.data.result.expiresIn - 5;

    return [accessToken, refreshToken, expiresAt];
}

async function requestRefreshToken(oldRefreshToken: string): Promise<[string, string, number]> {
    let body = {
        method: 'refreshToken',
        params: {
            refreshToken: oldRefreshToken
        }
    };

    const headers = {
        'Content-Type': 'application/json'
    };

    const response = await axios.put(process.env.APPSTORE_URL ?? '', body, { headers });

    const accessToken = response.data.result.accessToken;
    const refreshToken = response.data.result.refreshToken;
    const expiresAt = new Date().getTime() / 1000 + response.data.result.expiresIn - 5;

    return [accessToken, refreshToken, expiresAt];
}

async function registerCommand(accessToken: string) {
    const body = {
        method: "registerCommands",
        params: {
            appId: process.env.APP_ID,
            commands: [
                {
                    name: "tutorial",
                    scope: "desk",
                    description: "This is a desk command of App-tutorial",
                    actionFunctionName: "tutorial",
                    alfMode: "disable",
                    enabledByDefault: true,
                },
                {
                    name: "favorite",
                    scope: "desk",
                    description: "즐겨찾기한 동아리를 표시합니다",
                    actionFunctionName: "favorite",
                    alfMode: "disable",
                    enabledByDefault: true,
                },
                {
                    name: "search",
                    scope: "desk",
                    description: "동아리를 검색합니다",
                    actionFunctionName: "search",
                    alfMode: "disable",
                    enabledByDefault: true,
                },
                {
                    name: "apply",
                    scope: "desk",
                    description: "동아리 지원 버튼을 표시합니다",
                    actionFunctionName: "apply",
                    alfMode: "disable",
                    enabledByDefault: true,
                },
                {
                    name: "status",
                    scope: "desk",
                    description: "나의 지원 현황을 표시합니다",
                    actionFunctionName: "status",
                    alfMode: "disable",
                    enabledByDefault: true,
                },
                {
                    name: "calander",
                    scope: "desk",
                    description: "모집 일정을 표시합니다",
                    actionFunctionName: "calander",
                    alfMode: "disable",
                    enabledByDefault: true,
                },
                {
                    name: "uid",
                    scope: "desk",
                    description: "유저 아이디 리턴 (디버깅용)",
                    actionFunctionName: "uid",
                    alfMode: "disable",
                    enabledByDefault: true,
                }
            ]
        }
    };

    const headers = {
        'x-access-token': accessToken,
        'Content-Type': 'application/json'
    };

    const response = await axios.put(process.env.APPSTORE_URL ?? '', body, { headers });

    if (response.data.error != null) {
        throw new Error("register command error");
    }
}

async function sendAsBot(channelId: string, groupId: string, broadcast: boolean, plainText: string, rootMessageId?: string) {
    const body = {
        method: "writeGroupMessage",
        params: {
            channelId: channelId,
            groupId: groupId,
            rootMessageId: rootMessageId,
            broadcast: broadcast,
            dto: {
                plainText: plainText,
                botName: botName
            }
        }
    }

    const channelToken = await getToken(channelId);

    const headers = {
        'x-access-token': channelToken[0],
        'Content-Type': 'application/json'
    };

    const response = await axios.put(process.env.APPSTORE_URL ?? '', body, { headers });

    if (response.data.error != null) {
        throw new Error(response.data.error);
    }
}

function verification(x_signature: string, body: string): boolean {
    const key: crypto.KeyObject = crypto.createSecretKey(Buffer.from(process.env.SIGNING_KEY ?? '', 'hex'));
    const mac = crypto.createHmac('sha256', key);
    mac.update(body, 'utf8');

    const signature: string = mac.digest('base64');
    return signature === x_signature;
}

function tutorial(wamName: string, callerId: string, params: any) {
    const wamArgs = {
        message: tutorialMsg,
        managerId: callerId,
    } as { [key: string]: any }

    if (params.trigger.attributes) {
        defaultWamArgs.forEach(k => {
            if (k in params.trigger.attributes) {
                wamArgs[k] = params.trigger.attributes[k]
            }
        })
    }

    return ({
        result: {
            type: "wam",
            attributes: {
                appId: process.env.APP_ID,
                name: wamName,
                wamArgs: wamArgs,
            }
        }
    });
}

function apply(wamName: string, callerId: string, params: any) {

}

export { apply, getToken, requestIssueToken, registerCommand, sendAsBot, tutorial, verification };
