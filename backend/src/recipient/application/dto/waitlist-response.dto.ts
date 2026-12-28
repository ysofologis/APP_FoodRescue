import { Exclude, Expose } from 'class-transformer';
import { WaitlistJoinResult } from '../commands/join-waitlist.command';
import { ListingSuggestion } from '../queries/get-matching-listings.query';

@Exclude()
export class WaitlistResponseDto {
  @Expose()
  listingId!: string;

  @Expose()
  recipientId!: string;

  @Expose()
  priorityScore!: number;

  /** 1-based position in the queue after joining. */
  @Expose()
  position!: number;

  @Expose()
  queueLength!: number;

  static fromResult(r: WaitlistJoinResult): WaitlistResponseDto {
    const dto = new WaitlistResponseDto();
    dto.listingId = r.listingId;
    dto.recipientId = r.recipientId;
    dto.priorityScore = r.priorityScore;
    dto.position = r.position;
    dto.queueLength = r.queueLength;
    return dto;
  }
}

@Exclude()
export class ListingSuggestionResponseDto {
  @Expose()
  listingId!: string;

  @Expose()
  title!: string;

  @Expose()
  category!: string;

  @Expose()
  pickupWindowEnd!: string;

  @Expose()
  score!: number;

  @Expose()
  categoryMatch!: boolean;

  static fromSuggestion(s: ListingSuggestion): ListingSuggestionResponseDto {
    const dto = new ListingSuggestionResponseDto();
    dto.listingId = s.listingId;
    dto.title = s.title;
    dto.category = s.category;
    dto.pickupWindowEnd = s.pickupWindowEnd;
    dto.score = s.score;
    dto.categoryMatch = s.categoryMatch;
    return dto;
  }
}
