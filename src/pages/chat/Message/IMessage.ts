export interface IMessageAuthor {
    name: string;
    avatarUrl: string;
}

export interface IMessage {
    chat_id?: number;
    content: string;
    file?: string | null;
    encrypted?: boolean;
    id: number;
    is_read?: true;
    time: string;
    edited_at?: string | null;
    // Encrypted, and this browser could not open it.
    isLocked?: boolean;
    type: string;
    user_id: number;
    user?: { login: string; display_name: string | null; avatar: string | null };
}
