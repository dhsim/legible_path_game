export function taskStepCount(data) {
  const count=data.goalChoiceCount;
  return Number.isInteger(count)&&count>0&&count<=data.goals.length ? count : data.goals.length;
}
