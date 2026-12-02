import type { Platform, Remote } from "../domain";
export type { Platform };
export interface Credentials {
  token: string;
  refreshToken?: string;
  externalId: string;
  meta: Remote;
}
export interface PublishInput {
  targetId: string;
  text: string;
  media: {
    localPath: string;
    publicUrl?: string | null;
    mime: string;
    size: bigint;
  }[];
  options: Remote;
  checkpoint: Remote;
  saveCheckpoint: (value: Remote) => Promise<void>;
}
export interface PublishResult {
  externalId: string;
  liveUrl?: string;
  draftOnly?: boolean;
  warnings?: string[];
}
export interface PlatformAdapter {
  platform: Platform;
  capabilities: {
    publish: boolean;
    draftOnly?: boolean;
    inbox: boolean;
    comments: boolean;
    metrics: boolean;
    ads?: boolean;
  };
  publish(input: PublishInput): Promise<PublishResult>;
  sendMessage?(
    recipient: string,
    text: string,
    template?: Remote,
  ): Promise<string>;
  replyComment?(id: string, text: string): Promise<string>;
  privateReply?(id: string, text: string): Promise<string>;
  moderate?(id: string, action: "hide" | "delete"): Promise<void>;
  unpublish?(id: string, checkpoint?: Remote): Promise<void>;
  discover?(): Promise<Remote[]>;
  metrics?(postIds: string[]): Promise<Remote[]>;
  followers?(): Promise<number>;
  comments?(postId: string): Promise<Remote[]>;
  conversations?(): Promise<Remote[]>;
  notifications?(): Promise<Remote[]>;
}
