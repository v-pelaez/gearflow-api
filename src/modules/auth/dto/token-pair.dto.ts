export class TokenPairDto {
  /** Short-lived JWT for the Authorization: Bearer header */
  accessToken!: string;

  /** Single-use JWT to obtain a new pair; rotated on every refresh */
  refreshToken!: string;
}
