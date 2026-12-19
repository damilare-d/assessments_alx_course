import { Schema, Types, model } from 'mongoose';

export interface INotification {
  user: Types.ObjectId;
  event?: Types.ObjectId;
  type: 'reminder' | 'ticket' | 'event' | 'system';
  title: string;
  message: string;
  readAt?: Date;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    event: { type: Schema.Types.ObjectId, ref: 'Event' },
    type: { type: String, enum: ['reminder', 'ticket', 'event', 'system'], required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    readAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

notificationSchema.index({ user: 1, createdAt: -1 });

export const Notification = model<INotification>('Notification', notificationSchema);
