import { AppError } from './errors.js'
import { daysSchema } from './schemas.js'

export function assertTripVerificationComplete(daysInput: unknown[]) {
  const days = daysSchema.parse(daysInput)
  let missingActivityVerifications = 0
  let missingRouteVerifications = 0
  for (const day of days) for (let index = 0; index < day.activities.length; index += 1) {
    const activity = day.activities[index]!
    if (activity.verificationStatus !== 'verified') missingActivityVerifications += 1
    const previous = index > 0 ? day.activities[index - 1] : undefined
    const routeRequired = Boolean(previous?.poiId && activity.poiId)
    if (routeRequired && activity.travelFromPrevious?.status !== 'verified') missingRouteVerifications += 1
  }
  if (missingActivityVerifications > 0 || missingRouteVerifications > 0) {
    throw new AppError(409, 'TRIP_VERIFICATION_INCOMPLETE', 'Trip verification is incomplete', {
      missingActivityVerifications,
      missingRouteVerifications,
      missingCount: missingActivityVerifications + missingRouteVerifications,
    })
  }
}
