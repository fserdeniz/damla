/// Yaylı değer: hedefi her an değişebilir, hızını korur.
export class Spring {
    constructor(value, stiffness = 210, damping = 22) {
        this.value = value;
        this.target = value;
        this.velocity = 0;
        this.stiffness = stiffness;
        this.damping = damping;
    }

    step(dt) {
        for (let left = Math.min(dt, 0.05); left > 0; left -= 0.004) {
            const h = Math.min(left, 0.004);
            const force = (this.target - this.value) * this.stiffness - this.velocity * this.damping;
            this.velocity += force * h;
            this.value += this.velocity * h;
        }
    }

    settle() {
        this.value = this.target;
        this.velocity = 0;
    }

    get settled() {
        return Math.abs(this.target - this.value) < 0.3 && Math.abs(this.velocity) < 3;
    }
}
