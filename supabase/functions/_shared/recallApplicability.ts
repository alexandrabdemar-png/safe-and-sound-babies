/** A confirmation suppresses only its specific product/notice pair. */
export function shouldNotifyRecall(notApplicable: boolean | undefined): boolean {
  return notApplicable !== true;
}