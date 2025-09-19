import express, { Request, Response } from 'express';
import path from 'path';
import { apply, getToken, registerCommand, sendAsBot, tutorial, verification } from './util';


require("dotenv").config();

const app = express();

const WAM_NAME = 'wam_name';

async function startServer() {
    const [accessToken, refreshToken]: [string, string] = await getToken();
    await registerCommand(accessToken);
}

async function functionHandler(body: any) {
    const method = body.method;
    const callerId = body.context.caller.id;
    const channelId = body.context.channel.id;

    switch (method) {
        case 'tutorial':
            return tutorial(WAM_NAME, callerId, body.params);
        case 'sendAsBot':
            await sendAsBot(
                channelId,
                body.params.input.groupId,
                body.params.input.broadcast,
                "Message sent as a bot",
                body.params.input.rootMessageId
            );
            return ({ result: {} });
        case 'apply':
            // return apply(WAM_NAME, callerId, body.params);
            // await sendToUser(channelId, '', '신청하시겠습니까?');
            return ({ result: {} });
        case 'calander':
            return
        case 'favorite':
            return
        case 'search':
            return
        case 'status':
            return
        case 'uid':
            console.log(body);
            if (body.params.chat.type === 'group') {
                await sendAsBot(
                    channelId,
                    body.params.chat.id,
                    false,
                    callerId
                );
            }
            return ({ result: {} });

    }
}

async function server() {
    try {
        await startServer();

        app.use(express.json());
        app.use(`/resource/wam/${WAM_NAME}`, express.static(path.join(__dirname, '../../wam/dist')));

        app.put('/functions', (req: Request, res: Response) => {
            if (typeof req.headers['x-signature'] !== 'string' || verification(req.headers['x-signature'], JSON.stringify(req.body)) === false) {
                res.status(401).send('Unauthorized');
            }
            functionHandler(req.body).then(result => {
                res.send(result);
            });
        });

        app.listen(process.env.PORT, () => {
            console.log(`Server is running at http://localhost:${process.env.PORT}`);
        });
    } catch (error: any) {
        console.error('Error caught:', error);
    }
}

export { server };
