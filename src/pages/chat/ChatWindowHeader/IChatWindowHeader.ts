import {
    Button,
} from '../../../components/index.ts';
import { IUser } from '../IChat.ts';

export interface IChatWindowHeader {
    chatName: string;
    chatId: number;
    isDirect?: boolean;
    isSaved?: boolean;
    isCreator?: boolean;
    renameChatButton: Button,
    deleteChatButton: Button,
    avatarUrl?: string;
    // eslint-disable-next-line no-unused-vars
    events?: { [key: string]: (event: Event) => void };
    users: IUser[];
    usersFormattedString: string | undefined;
    userSettingsButton: Button,
    addUsersButton: Button,
    deleteUsersButton: Button,
}
